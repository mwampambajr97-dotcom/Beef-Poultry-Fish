// =====================================================
// Real authentication and data access, backed by Firebase.
//
// This replaces the earlier localStorage placeholder. Real email/
// password accounts are now checked by Firebase itself, not by
// this code. This file reacts to what Firebase reports and gives
// the rest of the site (plain, non-module scripts) a small public
// API via window.Auth, since they can't use `import` directly.
//
// SECURITY NOTE: this file decides what the page DISPLAYS. It
// does not decide who is allowed to do what - anyone can open the
// browser's dev tools and call Firebase directly, skipping this
// code entirely. The real enforcement lives in firestore.rules:
// new accounts are students unless they present the secret teacher
// invite code, and no account can change its own role afterwards.
// =====================================================

import { auth, db } from './firebase-config.js';
import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
    deleteUser,
    sendPasswordResetEmail,
    onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js';
import {
    doc,
    setDoc,
    getDoc,
    collection,
    addDoc,
    getDocs,
    query,
    orderBy,
    where,
    updateDoc
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';

// ---------- Account actions ----------

// Creates the login, then the profile. Everyone is a student unless they
// supply the teacher invite code; whether that code is actually valid is
// decided by firestore.rules, not here. This function only has to react
// honestly to the answer.
async function signUp(name, email, password, inviteCode) {
    const code = (inviteCode || '').trim();
    const credential = await createUserWithEmailAndPassword(auth, email, password);

    const profile = {
        name,
        role: code ? 'teacher' : 'student',
        email,
        createdAt: new Date().toISOString()
    };
    if (code) profile.inviteCode = code;

    try {
        await setDoc(doc(db, 'users', credential.user.uid), profile);
    } catch (err) {
        // The login exists but the profile was refused (most likely a wrong
        // invite code). Undo the login so nobody is left with an account
        // that has no profile, and so they can simply try again.
        try {
            await deleteUser(credential.user);
        } catch (undoErr) {
            console.error('Could not undo the half-created account:', undoErr);
            try { await signOut(auth); } catch (_) { /* nothing more to do */ }
        }

        if (code && err && err.code === 'permission-denied') {
            const friendly = new Error('That teacher invite code is not valid.');
            friendly.code = 'invalid-invite-code';
            throw friendly;
        }
        throw err;
    }

    return credential.user;
}

async function logIn(email, password) {
    const credential = await signInWithEmailAndPassword(auth, email, password);
    return credential.user;
}

// Asks Firebase to email a password-reset link. Firebase sends the email
// and hosts the page where the person chooses a new password; nothing about
// the new password ever passes through this site's code.
async function resetPassword(email) {
    await sendPasswordResetEmail(auth, (email || '').trim());
}

async function logOut() {
    await signOut(auth);
}

async function getProfile(uid) {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? snap.data() : null;
}

// ---------- Saving and reading practical results ----------

// Saves one reading for the signed-in student. Does nothing (and
// does not throw) if nobody is signed in — practicals still work
// locally without an account; the reading just is not saved
// anywhere. Callers should not need to await this; it fails
// silently (logged to the console) so a network hiccup never
// breaks the on-page experience.
async function saveReading(practical, sampleId, data) {
    if (!auth.currentUser) return null;
    try {
        const profile = window.Auth.currentProfile;
        const ref = await addDoc(collection(db, 'readings'), {
            uid: auth.currentUser.uid,
            name: profile ? profile.name : '',
            practical,
            sampleId,
            data,
            createdAt: new Date().toISOString()
        });
        return ref.id;
    } catch (err) {
        console.error('Could not save reading:', err);
        return null;
    }
}

// For the teacher dashboard: every reading from every student,
// newest first. Firestore's own security rules — not this
// function — are what actually stop a non-teacher account from
// getting real data back; a student calling this will simply get
// a permission error from Firestore.
async function getAllReadings() {
    const snap = await getDocs(query(collection(db, 'readings'), orderBy('createdAt', 'desc')));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ---------- A student's own results ----------
// The security rules only let a student read documents that belong to them,
// and Firestore insists the query itself proves that: it must filter on the
// student's own id. (The rules are a gate, not a filter.)
//
// These queries deliberately do NOT also ask Firestore to sort. Combining an
// equality filter with a sort on a different field needs a composite index,
// which would have to be created by hand in the Firebase console. A student's
// own entries are few, so they are sorted here instead, newest first.
async function getMyReadings() {
    if (!auth.currentUser) return [];
    const snap = await getDocs(query(collection(db, 'readings'), where('uid', '==', auth.currentUser.uid)));
    return snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

async function getMyCompletions() {
    if (!auth.currentUser) return [];
    const snap = await getDocs(query(collection(db, 'completions'), where('studentUid', '==', auth.currentUser.uid)));
    return snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((c) => !c.removedAt)   // a removed confirmation is never shown to the student
        .sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
}

// ---------- Teacher-verified real-lab completions ----------
// See the SECURITY NOTE at the top: only a teacher account can
// actually write these (enforced by firestore.rules, not just by
// this code), regardless of what this JavaScript tries to do.

// Every account with role: 'student', for the teacher to pick from
// when marking a completion — including students who have never
// opened the simulation, since this records the real, in-person
// lab, not simulator usage.
async function getAllStudents() {
    const snap = await getDocs(query(collection(db, 'users'), where('role', '==', 'student')));
    return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}

async function markCompletion(studentUid, studentName, practical, note) {
    if (!auth.currentUser) throw new Error('Not signed in.');
    const teacherProfile = window.Auth.currentProfile;
    const ref = await addDoc(collection(db, 'completions'), {
        studentUid,
        studentName,
        practical,
        note: note || '',
        teacherUid: auth.currentUser.uid,
        teacherName: teacherProfile ? teacherProfile.name : '',
        completedAt: new Date().toISOString()
    });
    return ref.id;
}

// Removes a confirmation the teacher marked by mistake. It is NOT deleted: it is
// stamped with who removed it and when, and every normal view hides it. That keeps
// a trace of the correction (and of who made it) instead of silently erasing the
// fact that someone once confirmed it. The security rules already let any teacher
// update a completion, so no rule change is needed.
async function removeCompletion(id) {
    if (!auth.currentUser) throw new Error('Not signed in.');
    const teacherProfile = window.Auth.currentProfile;
    await updateDoc(doc(db, 'completions', id), {
        removedAt: new Date().toISOString(),
        removedBy: auth.currentUser.uid,
        removedByName: teacherProfile ? teacherProfile.name : ''
    });
}

// Everything, including removed ones: the teacher dashboard shows both lists.
async function getAllCompletions() {
    const snap = await getDocs(query(collection(db, 'completions'), orderBy('completedAt', 'desc')));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ---------- Header rendering ----------

function renderAuthStatus(user, profile) {
    const container = document.getElementById('auth-status');
    if (!container) return;

    if (!user || !profile) {
        container.innerHTML = `<a href="login.html" class="auth-link">Log in</a>`;
        return;
    }

    // Teachers get the Dashboard; students get their own results page.
    const dashboardLink = profile.role === 'teacher'
        ? `<a href="teacher-dashboard.html" class="auth-link">Dashboard</a>`
        : `<a href="my-results.html" class="auth-link">My Results</a>`;

    container.innerHTML = `
        <span class="auth-name">${escapeHtml(profile.name)} &middot; ${escapeHtml(profile.role)}</span>
        ${dashboardLink}
        <a href="#" class="auth-link" id="logout-link">Log out</a>
    `;

    const logoutLink = document.getElementById('logout-link');
    if (logoutLink) {
        logoutLink.addEventListener('click', async (event) => {
            event.preventDefault();
            await logOut();
            window.location.href = 'index.html';
        });
    }
}

// ---------- Logged-out prompt on practical pages ----------

// Only allows a plain page name like "chromameter.html" as the place to
// return to after login. Anything else falls back to the home page, so
// the ?next= value in a link can never be used to send someone elsewhere.
function safeNextPage(value) {
    if (typeof value === 'string' && /^[A-Za-z0-9_-]+\.html$/.test(value)) {
        return value;
    }
    return 'index.html';
}

function renderLoginPrompt(user) {
    const main = document.querySelector('main[data-login-prompt]');
    if (!main) return;

    const existing = document.querySelector('.login-prompt');
    if (user) {
        if (existing) existing.remove();
        return;
    }
    if (existing) return; // already shown, don't duplicate

    const currentPage = window.location.pathname.split('/').pop() || 'index.html';
    const notice = document.createElement('p');
    notice.className = 'login-prompt';
    notice.innerHTML = `You are not logged in. You can still practise, but nothing here is saved. `
        + `<a href="login.html?next=${encodeURIComponent(safeNextPage(currentPage))}">Log in</a>`;

    const breadcrumb = main.querySelector('.session-breadcrumb');
    if (breadcrumb) {
        breadcrumb.insertAdjacentElement('afterend', notice);
    } else {
        main.prepend(notice);
    }
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

// ---------- Wire it all together ----------

window.Auth = {
    signUp,
    logIn,
    logOut,
    resetPassword,
    getProfile,
    saveReading,
    getAllReadings,
    getMyReadings,
    getMyCompletions,
    getAllStudents,
    markCompletion,
    removeCompletion,
    getAllCompletions,
    safeNextPage,
    currentUser: null,
    currentProfile: null
};

onAuthStateChanged(auth, async (user) => {
    const profile = user ? await getProfile(user.uid) : null;
    window.Auth.currentUser = user;
    window.Auth.currentProfile = profile;

    renderAuthStatus(user, profile);
    renderLoginPrompt(user);

    // Lets any page react once we know the real sign-in state
    // (the teacher dashboard uses this to decide what to query).
    window.dispatchEvent(new CustomEvent('auth-ready', { detail: { user, profile } }));
});
