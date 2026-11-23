// =====================================================
// Teacher Dashboard
// Waits for auth.js to confirm who is signed in, then either
// shows real student data (if the signed-in account is a
// teacher), or a plain explanation if not. The real access
// control is enforced by Firestore's security rules — this
// script's role check is just so a student sees a clear
// message instead of a confusing permissions error.
//
// Two distinct kinds of record are shown here:
// - "Simulation activity" (readings): generated automatically
//   by the app as students practise. Proves practice happened,
//   nothing more.
// Teacher activity: teachers can use the practicals too (they need to
// check that saving works), and that is saved like anyone else's. It is
// kept out of the student picture by default, though, so testing does not
// look like extra students. Who counts as a student is decided from the
// `users` collection (role 'student'), NOT from anything written on the
// reading itself, because a student can write whatever they like on their
// own reading but cannot change their own role (see firestore.rules).
// If the student list cannot be loaded, nothing is hidden: it is better to
// show too much than to hide a student's work by mistake.
//
// - "Real lab completions": only ever created by a teacher,
//   through the form on this page, after actually witnessing
//   a student complete the real practical. The app has no way
//   to generate these on its own.
// =====================================================

// How a result is worded lives in results-format.js, shared with the student's
// My Results page, so the two can never describe the same entry differently.
const { practicalLabel, resultSummary, formatWhen, escapeHtml, plural } = window.ResultsFormat;

const stateBox = document.getElementById('dashboard-state');

const markCard = document.getElementById('mark-completion-card');
const completionForm = document.getElementById('completion-form');
const studentSelect = document.getElementById('completion-student');
const practicalSelect = document.getElementById('completion-practical');
const noteInput = document.getElementById('completion-note');
const completionSubmitBtn = document.getElementById('completion-submit-btn');
const completionStatus = document.getElementById('completion-status');

const completionsSection = document.getElementById('completions-section');
const completionsCount = document.getElementById('completions-count');
const completionsBody = document.getElementById('completions-body');
const completionsStatus = document.getElementById('completions-status');
const removedDetails = document.getElementById('removed-details');
const removedSummary = document.getElementById('removed-summary');
const removedBody = document.getElementById('removed-body');

const summaryCard = document.getElementById('summary-card');
const summaryText = document.getElementById('summary-text');
const readingsSection = document.getElementById('readings-section');
const readingsCount = document.getElementById('readings-count');
const readingsBody = document.getElementById('readings-body');
const activityToggle = document.getElementById('activity-toggle');
const showNonStudent = document.getElementById('show-nonstudent');
const activityToggleText = document.getElementById('activity-toggle-text');

let allReadings = [];
let studentUids = null; // null = the student list could not be loaded

window.addEventListener('auth-ready', async (event) => {
    const { user, profile } = event.detail;

    if (!user) {
        showMessage('You need to log in to view this page.');
        return;
    }

    if (!profile || profile.role !== 'teacher') {
        showMessage('This page is for teacher accounts only.');
        return;
    }

    const [studentsRes, completionsRes, readingsRes] = await Promise.allSettled([
        window.Auth.getAllStudents(),
        window.Auth.getAllCompletions(),
        window.Auth.getAllReadings()
    ]);

    // Simulation activity is the page's baseline. If even that can't
    // load, there is nothing useful to show.
    if (readingsRes.status === 'rejected') {
        console.error(readingsRes.reason);
        showMessage('Could not load student data. Check your connection and try refreshing.');
        return;
    }

    stateBox.hidden = true;
    stateBox.innerHTML = '';
    allReadings = readingsRes.value;
    studentUids = studentsRes.status === 'fulfilled' ? new Set(studentsRes.value.map((s) => s.uid)) : null;
    renderReadings();

    // Completions are loaded separately so that a problem with them
    // (for example, new security rules not yet published) doesn't take
    // the whole dashboard down with it.
    if (studentsRes.status === 'fulfilled' && completionsRes.status === 'fulfilled') {
        populateStudentSelect(studentsRes.value);
        markCard.hidden = false;
        renderCompletions(completionsRes.value);
    } else {
        console.error(studentsRes.reason || completionsRes.reason);
        document.getElementById('completions-unavailable').hidden = false;
    }
});

completionForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const option = studentSelect.selectedOptions[0];
    const studentUid = studentSelect.value;
    const studentName = option ? option.textContent : '';
    const practical = practicalSelect.value;
    const note = noteInput.value.trim();

    if (!studentUid) return;

    completionSubmitBtn.disabled = true;
    completionSubmitBtn.textContent = 'Saving\u2026';
    setCompletionStatus('', '');

    try {
        await window.Auth.markCompletion(studentUid, studentName, practical, note);
        setCompletionStatus(`Marked \u2014 ${studentName}, ${practicalLabel(practical)}.`, 'success');
        noteInput.value = '';
        studentSelect.selectedIndex = 0;

        const completions = await window.Auth.getAllCompletions();
        renderCompletions(completions);
    } catch (err) {
        console.error(err);
        setCompletionStatus('Could not save this. Check your connection and try again.', 'error');
    } finally {
        completionSubmitBtn.disabled = false;
        completionSubmitBtn.textContent = 'Mark as completed';
    }
});

function showMessage(text) {
    stateBox.innerHTML = `<p class="disclaimer-note">${escapeHtml(text)}</p>`;
}

function setCompletionStatus(text, kind) {
    completionStatus.textContent = text;
    completionStatus.className = 'checklist-submit-status' + (kind ? ` checklist-submit-status--${kind}` : '');
}

function populateStudentSelect(students) {
    const sorted = [...students].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    const options = sorted.map((s) => `<option value="${escapeHtml(s.uid)}">${escapeHtml(s.name || s.email || 'Unnamed')}</option>`);
    studentSelect.innerHTML = `<option value="" disabled selected>Choose a student&hellip;</option>` + options.join('');
}

// `completions` is everything, removed ones included: the removed ones go in their
// own list underneath, so a correction leaves a visible trace.
let allCompletions = [];

function renderCompletions(completions) {
    allCompletions = completions;
    const active = completions.filter((c) => !c.removedAt);
    const removed = completions.filter((c) => c.removedAt);

    completionsCount.textContent = `${active.length} completion${active.length === 1 ? '' : 's'}`;
    completionsBody.innerHTML = active.length
        ? active.map(completionRowHtml).join('')
        : `<tr><td colspan="6" class="specimen-empty">No real-lab completions marked yet.</td></tr>`;
    completionsSection.hidden = false;

    removedDetails.hidden = removed.length === 0;
    removedSummary.textContent = `Removed confirmations (${removed.length})`;
    removedBody.innerHTML = removed.map(removedRowHtml).join('');
}

function completionRowHtml(c) {
    return `
        <tr data-id="${escapeHtml(c.id)}">
            <td>${escapeHtml(c.studentName || 'Unknown')}</td>
            <td>${escapeHtml(practicalLabel(c.practical))}</td>
            <td>${escapeHtml(c.note || '')}</td>
            <td>${escapeHtml(c.teacherName || '')}</td>
            <td>${escapeHtml(formatWhen(c.completedAt))}</td>
            <td class="row-actions">${removeButtonHtml(c.id)}</td>
        </tr>
    `;
}

function removedRowHtml(c) {
    return `
        <tr>
            <td>${escapeHtml(c.studentName || 'Unknown')}</td>
            <td>${escapeHtml(practicalLabel(c.practical))}</td>
            <td>${escapeHtml(c.teacherName || '')}</td>
            <td>${escapeHtml(c.removedByName || '')}</td>
            <td>${escapeHtml(formatWhen(c.removedAt))}</td>
        </tr>
    `;
}

function removeButtonHtml(id) {
    return `<button type="button" class="row-action" data-action="remove" data-id="${escapeHtml(id)}">Remove</button>`;
}

function confirmHtml(id) {
    return `<span class="row-confirm">Remove this confirmation?
        <button type="button" class="row-action row-action--danger" data-action="confirm" data-id="${escapeHtml(id)}">Yes, remove</button>
        <button type="button" class="row-action" data-action="cancel" data-id="${escapeHtml(id)}">Cancel</button></span>`;
}

function setCompletionsStatus(text, kind) {
    completionsStatus.textContent = text;
    completionsStatus.className = 'checklist-submit-status' + (kind ? ` checklist-submit-status--${kind}` : '');
}

// Removing is two steps on purpose: one careless click must not change a student's record.
// Only one row can be asking "are you sure?" at a time.
completionsBody.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const id = button.dataset.id;
    const row = button.closest('tr');
    const cell = row.querySelector('.row-actions');
    const action = button.dataset.action;

    if (action === 'remove') {
        completionsBody.querySelectorAll('.row-actions').forEach((c) => {
            c.innerHTML = removeButtonHtml(c.closest('tr').dataset.id);
        });
        cell.innerHTML = confirmHtml(id);
        setCompletionsStatus('', '');
    } else if (action === 'cancel') {
        cell.innerHTML = removeButtonHtml(id);
    } else if (action === 'confirm') {
        cell.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        const item = allCompletions.find((c) => c.id === id);
        const label = item ? `${item.studentName || 'this student'} (${practicalLabel(item.practical)})` : 'this confirmation';
        try {
            await window.Auth.removeCompletion(id);
            renderCompletions(await window.Auth.getAllCompletions());
            setCompletionsStatus(`Removed the confirmation for ${label}. It is kept in the list of removed confirmations below.`, 'success');
        } catch (err) {
            console.error(err);
            renderCompletions(allCompletions);
            setCompletionsStatus('Could not remove it. Check your connection and try again.', 'error');
        }
    }
});

showNonStudent.addEventListener('change', renderReadings);

function isStudentEntry(r) {
    return studentUids === null || studentUids.has(r.uid);
}

function renderReadings() {
    const studentEntries = allReadings.filter(isStudentEntry);
    const otherEntries = allReadings.filter((r) => !isStudentEntry(r));

    // Offer the tick-box only when it would change something.
    activityToggle.hidden = otherEntries.length === 0;
    activityToggleText.textContent = `Include teacher and other non-student activity (${otherEntries.length})`;
    const include = !activityToggle.hidden && showNonStudent.checked;
    const visible = include ? allReadings : studentEntries;

    const studentCount = new Set(studentEntries.map((r) => r.uid)).size;
    const otherCount = new Set(otherEntries.map((r) => r.uid)).size;

    if (allReadings.length === 0) {
        summaryText.textContent = 'No simulation activity recorded yet.';
    } else {
        let summary = `${studentEntries.length} simulation ${plural(studentEntries.length, 'entry', 'entries')} from ${studentCount} ${plural(studentCount, 'student', 'students')}`;
        if (otherEntries.length && include) {
            summary += `, plus ${otherEntries.length} ${plural(otherEntries.length, 'entry', 'entries')} from ${otherCount} non-student ${plural(otherCount, 'account', 'accounts')}`;
        }
        summary += '.';
        if (otherEntries.length && !include) {
            summary += ` ${otherEntries.length} non-student ${plural(otherEntries.length, 'entry', 'entries')} hidden.`;
        }
        summaryText.textContent = summary;
    }
    summaryCard.hidden = false;

    readingsCount.textContent = `${visible.length} ${plural(visible.length, 'reading', 'readings')}`;
    let empty = 'No simulation activity yet.';
    if (allReadings.length > 0 && visible.length === 0) {
        empty = 'No student activity yet. Tick the box above to see teacher activity.';
    }
    readingsBody.innerHTML = visible.length
        ? visible.map(readingRowHtml).join('')
        : `<tr><td colspan="5" class="specimen-empty">${escapeHtml(empty)}</td></tr>`;
    readingsSection.hidden = false;
}

function readingRowHtml(r) {
    const tag = isStudentEntry(r) ? '' : ' <span class="non-student-tag">(non-student)</span>';
    return `
        <tr>
            <td>${escapeHtml(r.name || 'Unknown')}${tag}</td>
            <td>${escapeHtml(practicalLabel(r.practical))}</td>
            <td>${escapeHtml(r.sampleId || '')}</td>
            <td>${escapeHtml(resultSummary(r))}</td>
            <td>${escapeHtml(formatWhen(r.createdAt))}</td>
        </tr>
    `;
}

