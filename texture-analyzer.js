// =====================================================
// Texture Analyzer simulation
// Simulates a force-deflection curve for a shear test
// and reports the peak shear force per sample.
// =====================================================

// -----------------------------------------------------
// REFERENCE DATA — sourced values live here, kept
// separate from the simulation logic below.
// -----------------------------------------------------
const TEXTURE_CONFIG = {
    // Simulated peak force range (Newtons) for the curve generator.
    // Illustrative range only — not sourced from the practical
    // manual, which does not state one.
    PEAK_FORCE_RANGE: [15, 38],

    // Tenderness classification thresholds shown on each ticket.
    // IMPORTANT: the manual's own "Data and Calculations" section
    // is blank — it states no interpretation thresholds at all.
    // These bands (Tender / Average / Tough) were invented for
    // this simulation to make the result meaningful to a student,
    // NOT supplied by the manual or confirmed by the supervisor.
    //
    // Checked online: published tender/tough cut-offs turned up for BEEF
    // only (for example consumer-based beef work reports tender below
    // about 39.6 N, and Meat Standards Australia uses roughly 8 kgf and
    // 11 kgf). They depend on the blade, cooking method and species, so
    // they cannot be copied across to poultry, and no poultry-specific
    // cut-off was found. These bands therefore stay a placeholder.
    TENDERNESS_BANDS: {
        TENDER_MAX: 22,
        AVERAGE_MAX: 30
        // above AVERAGE_MAX is classified "Tough"
    }
};

const form = document.getElementById('reading-form');
const sampleIdInput = document.getElementById('sample-id');
const measureBtn = document.getElementById('measure-btn');

const curveLine = document.getElementById('curve-line');
const valPeak = document.getElementById('val-peak');
const valLabel = document.getElementById('val-label');
const curveDot = document.getElementById('curve-dot');
const machineSvg = document.getElementById('machine-svg');
const peakDot = document.getElementById('curve-peak-dot');
const peakLabel = document.getElementById('curve-peak-label');
const status = document.getElementById('instrument-status');

const grid = document.getElementById('specimen-grid');
const emptyMsg = document.getElementById('specimen-empty');
const logCount = document.getElementById('log-count');

const averageBlock = document.getElementById('specimen-average');
const avgPeak = document.getElementById('avg-peak');

const readings = []; // { id, sampleId, peakForce }
let nextId = 1;

// The whole machine, with the blade hovering above the sample. This also builds the
// blade-and-sample drawing, and hands it back so the test can be played into it.
const rigSvg = TextureMachine.render(machineSvg);

form.addEventListener('submit', (event) => {
    event.preventDefault();
    const sampleId = sampleIdInput.value.trim();

    if (!sampleId) {
        status.textContent = 'Enter a sample ID before running a test.';
        return;
    }

    measureBtn.disabled = true;
    status.textContent = 'Blade coming down to touch the sample…';
    curveLine.setAttribute('points', '');
    hideDot();
    hidePeak();
    valLabel.textContent = 'Force now';
    valPeak.textContent = '0.0 N';

    // The whole test is worked out first, exactly as before; the animation
    // then plays it back. The picture shows the numbers, it never changes them.
    const { points, peakForce, peakPosition } = simulateCurve(sampleId);

    ShearRig.play({
        svg: rigSvg, points, peakForce, peakPosition,
        onFrame: ({ phase, t, force }) => {
            if (phase !== 'test') return;
            drawCurveUpTo(points, t, force);
            valPeak.textContent = `${force.toFixed(1)} N`;
            status.textContent = 'Test running…';
        },
        // Nothing is recorded until the test has actually finished.
        onDone: () => finishRun(sampleId, peakForce, points)
    });
});

function finishRun(sampleId, peakForce, points) {
    drawCurve(points);
    hideDot();
    showPeak(points, peakForce);
    valLabel.textContent = 'Peak shear force';
    valPeak.textContent = `${peakForce.toFixed(1)} N`;

    const reading = { id: nextId++, sampleId, peakForce };
    readings.push(reading);
    addSpecimenTicket(reading);
    updateSummary();

    status.textContent = `Peak force reached: ${peakForce.toFixed(1)} N.`;
    measureBtn.disabled = false;

    window.Auth?.saveReading('texture-analyzer', sampleId, { peakForce });
}

// Builds a plausible force-vs-displacement curve:
// force rises roughly linearly, peaks (the shear point),
// then drops off as the blade passes through the sample.
const batchTrueForce = {}; // Sample ID -> true peak force, set once per ID

// Same idea as Chromameter: a given Sample ID always has the same
// underlying peak force. Re-testing the same sample gives a similar,
// not identical, result — not a totally different one each time.
function getTruePeakForce(sampleId) {
    if (batchTrueForce[sampleId] === undefined) {
        const rand = seededRandom(hashString(sampleId));
        batchTrueForce[sampleId] = rangeFromSeed(rand(), ...TEXTURE_CONFIG.PEAK_FORCE_RANGE);
    }
    return batchTrueForce[sampleId];
}

function simulateCurve(sampleId) {
    const truePeak = getTruePeakForce(sampleId);
    const aimedPeak = truePeak + (Math.random() - 0.5) * 2; // ±1N test-to-test variation
    const bendsAt = randomInRange(0.45, 0.6); // where along the curve the sample gives way
    const pointCount = 40;
    const points = [];

    for (let i = 0; i <= pointCount; i++) {
        const t = i / pointCount; // 0 to 1, position along the test
        let force;

        if (t <= bendsAt) {
            // Rising phase, with a little natural noise
            force = (t / bendsAt) * aimedPeak;
        } else {
            // Falling phase after the sample shears
            const fallT = (t - bendsAt) / (1 - bendsAt);
            force = aimedPeak * (1 - fallT) * 0.85;
        }

        force += (Math.random() - 0.5) * (aimedPeak * 0.04); // small jitter
        points.push({ x: t, y: Math.max(0, force) });
    }

    // The reading is the highest point the machine recorded, which is how the manual
    // defines the shear force. It is NOT the value the curve was built around: the small
    // jitter can push a point a little above or below that, and the number shown must
    // match the top of the curve the student can see.
    const top = points.reduce((best, p) => (p.y > best.y ? p : best), points[0]);
    return { points, peakForce: top.y, peakPosition: top.x };
}

function randomInRange(min, max) {
    return Math.random() * (max - min) + min;
}

// The curve's drawing area, in the units of its <svg>.
const CURVE = { W: 300, H: 120, PAD: 6 };

// Converts the 0-1 normalised points into drawing coordinates. `scaleFrom` fixes the
// vertical scale, so a curve still being drawn does not keep rescaling as it grows.
function curveCoords(points, scaleFrom = points) {
    const maxForce = Math.max(...scaleFrom.map(p => p.y), 1);
    return points.map(p => ({
        x: p.x * CURVE.W,
        y: CURVE.H - CURVE.PAD - (p.y / maxForce) * (CURVE.H - CURVE.PAD * 2)
    }));
}

function drawCurve(points, scaleFrom = points) {
    const coords = curveCoords(points, scaleFrom);
    curveLine.setAttribute('points', coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' '));
    return coords[coords.length - 1];
}

// The curve as far as the blade has got, with a dot at the tip.
function drawCurveUpTo(points, t, force) {
    const visible = points.filter(p => p.x <= t);
    // Add the exact tip only if it falls between two stored points; at the very end it
    // IS the last stored point, and adding it again would repeat it.
    if (visible.length === 0 || visible[visible.length - 1].x < t - 1e-9) visible.push({ x: t, y: force });
    const tip = drawCurve(visible, points);
    curveDot.setAttribute('cx', tip.x.toFixed(1));
    curveDot.setAttribute('cy', tip.y.toFixed(1));
    curveDot.setAttribute('visibility', 'visible');
}

function hideDot() {
    curveDot.setAttribute('visibility', 'hidden');
}

// Marks the highest point of the finished curve and says what it is, as the software
// on a real instrument does. These are ordinary page elements laid over the curve (not
// text inside the stretched drawing, which would be distorted), placed by percentages.
function showPeak(points, peakForce) {
    const coords = curveCoords(points);
    let top = 0;
    points.forEach((p, i) => { if (p.y > points[top].y) top = i; });
    const left = `${(coords[top].x / CURVE.W) * 100}%`;
    const topPct = `${(coords[top].y / CURVE.H) * 100}%`;
    peakDot.style.left = left;
    peakDot.style.top = topPct;
    peakLabel.style.left = left;
    peakLabel.style.top = topPct;
    peakLabel.textContent = `${peakForce.toFixed(1)} N`;
    peakDot.hidden = false;
    peakLabel.hidden = false;
}

function hidePeak() {
    peakDot.hidden = true;
    peakLabel.hidden = true;
}

function addSpecimenTicket(reading) {
    if (readings.length === 1) {
        emptyMsg.remove();
    }

    const ticket = document.createElement('div');
    ticket.className = 'specimen-ticket';
    ticket.dataset.id = reading.id;
    ticket.innerHTML = `
        <div class="specimen-ticket-id">
            <span>${escapeHtml(reading.sampleId)}</span>
            <button type="button" class="specimen-remove" aria-label="Remove this reading">&times;</button>
        </div>
        <div class="specimen-ticket-values">
            <span>Peak force <b>${reading.peakForce.toFixed(1)} N</b></span>
            <span class="specimen-tag" title="Illustrative only — not a confirmed lab standard">${classifyTenderness(reading.peakForce)}*</span>
        </div>
    `;

    ticket.querySelector('.specimen-remove').addEventListener('click', () => {
        const index = readings.findIndex(r => r.id === reading.id);
        if (index > -1) readings.splice(index, 1);
        ticket.remove();
        updateSummary();

        if (readings.length === 0) {
            grid.appendChild(emptyMsg);
        }
    });

    grid.appendChild(ticket);
}

// Rough classification purely for interpretive context in this simulation.
// Placeholder classification — see TEXTURE_CONFIG above.
// Not sourced from the manual; pending supervisor confirmation.
function classifyTenderness(peakForce) {
    if (peakForce < TEXTURE_CONFIG.TENDERNESS_BANDS.TENDER_MAX) return 'Tender';
    if (peakForce < TEXTURE_CONFIG.TENDERNESS_BANDS.AVERAGE_MAX) return 'Average';
    return 'Tough';
}

function updateSummary() {
    logCount.textContent = `${readings.length} reading${readings.length === 1 ? '' : 's'}`;

    if (readings.length === 0) {
        averageBlock.hidden = true;
        return;
    }

    const total = readings.reduce((sum, r) => sum + r.peakForce, 0);
    avgPeak.textContent = (total / readings.length).toFixed(1);
    averageBlock.hidden = false;
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}
