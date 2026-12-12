// =====================================================
// Texture analyzer — a drawn ILLUSTRATION of the whole instrument,
// used by the Texture Analyzer practical.
//
// It puts the blade-and-sample drawing (shear-rig.js) inside a full
// machine: a column, an arm that carries the load cell, and the base
// with its control buttons and emergency stop. As the blade comes down,
// the arm and load cell travel with it, which shows where the force
// comes from: the load cell is the force sensor, and the blade pushes
// on it through the arm.
//
// It is a GENERIC drawing of this kind of instrument, made for this page.
// It is not a copy of any manufacturer's photograph and carries no brand
// or model name, because the manual names the maker but not the model, so
// the lab's own machine may look different. The page says so.
//
// Parts are marked with numbered badges, explained by a plain legend under
// the picture, rather than with words inside the drawing: text inside a
// scaled drawing shrinks and collides, numbers do not.
//
// Layout of this file:
//   1. The layout maths (pure, no browser needed, unit-tested)
//   2. Drawing the machine
// Everything is exposed as window.TextureMachine.
// =====================================================

(function () {
    const R = window.ShearRig;

    const VIEW = { W: 300, H: 330 };
    const SCALE = 0.62;      // the blade-and-sample drawing is shown at this size
    const BASE_TOP = 268;    // the top of the base, where the sample's platform rests

    const ARM = { x: 44, w: 126, h: 30 };
    const LOAD_CELL = { cx: 150, w: 16, h: 12 };
    const COLUMN = { x: 44, w: 32, top: 30 };
    const BADGE_R = 7.5;

    // Where the blade-and-sample drawing sits, so that its platform rests on the
    // base and its blade hangs from the load cell.
    const RIG_X = LOAD_CELL.cx - SCALE * R.CX;
    const RIG_Y = BASE_TOP - SCALE * R.PLATE_BOTTOM;

    // ---------- 1. Layout ----------
    // Everything that moves, for a blade whose tip is at `tipY` (in the blade
    // drawing's own units). All results are in the machine drawing's units.
    function layoutFor(tipY) {
        const loadCellBottom = RIG_Y + SCALE * (tipY - R.BLADE_LENGTH);
        const armY = loadCellBottom - (ARM.h + LOAD_CELL.h);
        return {
            loadCellBottom,
            armY,
            badges: {
                arm:      { x: ARM.x + ARM.w + 12,    y: armY + 15 },
                loadCell: { x: 130,                   y: armY + ARM.h + 10 },
                blade:    { x: 168,                   y: loadCellBottom + 4 }
            }
        };
    }

    // Badges that never move.
    const STATIC_BADGES = {
        sample:  { x: 225, y: 243 },
        buttons: { x: 206, y: 296 },
        stop:    { x: 266, y: 296 }
    };

    const NUMBER = { arm: 1, loadCell: 2, blade: 3, sample: 4, buttons: 5, stop: 6 };

    // Where the top of the sample is, in machine units.
    const SAMPLE_TOP = RIG_Y + SCALE * R.SAMPLE.y;
    const SAMPLE_RECT = {
        left: RIG_X + SCALE * R.SAMPLE.x,
        right: RIG_X + SCALE * (R.SAMPLE.x + R.SAMPLE.w),
        top: SAMPLE_TOP,
        bottom: RIG_Y + SCALE * (R.SAMPLE.y + R.SAMPLE.h)
    };

    // ---------- 2. Drawing ----------
    const NS = 'http://www.w3.org/2000/svg';

    function el(tag, attrs) {
        const node = document.createElementNS(NS, tag);
        for (const key in attrs) node.setAttribute(key, attrs[key]);
        return node;
    }

    function badge(part, x, y) {
        const g = el('g', { class: 'machine-badge', 'data-part': part, transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` });
        g.appendChild(el('circle', { r: BADGE_R, fill: '#d9a066', stroke: '#1b252e', 'stroke-width': 1.5 }));
        const t = el('text', { x: 0, y: 3.3, 'text-anchor': 'middle', 'font-size': 9.5, 'font-weight': 700, 'font-family': 'IBM Plex Mono, monospace', fill: '#1b252e' });
        t.textContent = String(NUMBER[part]);
        g.appendChild(t);
        return g;
    }

    function render(svg) {
        svg.textContent = '';

        // Fine ridges for the black bellows that cover the column.
        const defs = el('defs', {});
        const pattern = el('pattern', { id: 'machine-bellows', width: 32, height: 6, patternUnits: 'userSpaceOnUse' });
        pattern.appendChild(el('rect', { width: 32, height: 6, fill: '#10161c' }));
        pattern.appendChild(el('rect', { y: 0, width: 32, height: 2.4, fill: '#2a343e' }));
        defs.appendChild(pattern);
        svg.appendChild(defs);

        svg.appendChild(el('rect', { width: VIEW.W, height: VIEW.H, rx: 10, fill: '#1b252e' }));
        svg.appendChild(el('ellipse', { cx: 149, cy: 319, rx: 132, ry: 6, fill: 'rgba(0,0,0,0.35)' }));

        // The column: black bellows with a white cap.
        svg.appendChild(el('rect', { x: COLUMN.x, y: COLUMN.top, width: COLUMN.w, height: BASE_TOP - COLUMN.top, fill: 'url(#machine-bellows)' }));
        svg.appendChild(el('ellipse', { cx: COLUMN.x + COLUMN.w / 2, cy: COLUMN.top - 4, rx: COLUMN.w / 2 + 6, ry: 8, fill: '#f4f6f7', stroke: '#cfd6db', 'stroke-width': 1 }));

        // The base, its control strip and buttons, and the emergency stop.
        svg.appendChild(el('rect', { x: 24, y: BASE_TOP, width: 250, height: 46, rx: 8, fill: '#e8ecef', stroke: '#bcc5cc', 'stroke-width': 1 }));
        svg.appendChild(el('rect', { x: 40, y: 286, width: 190, height: 20, rx: 10, fill: '#26417a' }));
        [62, 82, 102, 122, 142].forEach((x) => svg.appendChild(el('circle', { cx: x, cy: 296, r: 4.2, fill: '#f4f6f7' })));
        svg.appendChild(el('circle', { cx: 246, cy: 296, r: 9, fill: '#c0392b', stroke: '#7f1d1d', 'stroke-width': 1.5 }));
        svg.appendChild(el('circle', { cx: 246, cy: 296, r: 4.5, fill: '#e25b4c' }));

        // The blade and sample, drawn by shear-rig.js, with the platform resting on the base.
        const rig = el('svg', {
            id: 'rig-svg', x: RIG_X.toFixed(2), y: RIG_Y.toFixed(2),
            width: (320 * SCALE).toFixed(2), height: (170 * SCALE).toFixed(2),
            viewBox: '0 0 320 170', overflow: 'visible', 'aria-hidden': 'true'
        });
        svg.appendChild(rig);
        R.renderRig(rig, { labels: false });

        // The arm and load cell, and the three badges that travel with them.
        const arm = el('g', { id: 'machine-arm' });
        arm.appendChild(el('rect', { x: ARM.x, y: 0, width: ARM.w, height: ARM.h, rx: 8, fill: '#f1f4f5', stroke: '#c7cfd5', 'stroke-width': 1 }));
        arm.appendChild(el('line', { x1: 54, y1: 15, x2: 118, y2: 15, stroke: '#d3dadf', 'stroke-width': 2, 'stroke-linecap': 'round' }));
        arm.appendChild(el('polygon', { points: '137,6 146,23 128,23', fill: '#f0b429', stroke: '#3a3a3a', 'stroke-width': 1, 'stroke-linejoin': 'round' }));
        arm.appendChild(el('line', { x1: 137, y1: 11, x2: 137, y2: 17, stroke: '#3a3a3a', 'stroke-width': 1.5, 'stroke-linecap': 'round' }));
        arm.appendChild(el('circle', { cx: 137, cy: 20, r: 0.9, fill: '#3a3a3a' }));
        arm.appendChild(el('rect', { x: LOAD_CELL.cx - LOAD_CELL.w / 2, y: ARM.h, width: LOAD_CELL.w, height: LOAD_CELL.h, rx: 2, fill: '#aeb8c0', stroke: '#7e8a94', 'stroke-width': 1 }));
        arm.appendChild(el('line', { x1: LOAD_CELL.cx - LOAD_CELL.w / 2, y1: ARM.h + 4, x2: LOAD_CELL.cx + LOAD_CELL.w / 2, y2: ARM.h + 4, stroke: '#7e8a94', 'stroke-width': 0.8 }));
        ['arm', 'loadCell', 'blade'].forEach((part) => {
            const local = layoutFor(R.approachTipY(0)).badges[part];
            const first = layoutFor(R.approachTipY(0));
            arm.appendChild(badge(part, local.x, local.y - first.armY));
        });
        svg.appendChild(arm);

        // The badges that stay put.
        ['sample', 'buttons', 'stop'].forEach((part) => svg.appendChild(badge(part, STATIC_BADGES[part].x, STATIC_BADGES[part].y)));

        // The arm follows the blade: shear-rig.js announces the blade's position
        // each time it draws, and the arm moves to suit.
        function follow(tipY) {
            arm.setAttribute('transform', `translate(0 ${layoutFor(tipY).armY.toFixed(2)})`);
        }
        rig.addEventListener('rig-paint', (event) => follow(event.detail.tipY));
        follow(R.approachTipY(0));

        return rig;
    }

    window.TextureMachine = {
        VIEW, SCALE, BASE_TOP, ARM, LOAD_CELL, COLUMN, BADGE_R, RIG_X, RIG_Y,
        SAMPLE_TOP, SAMPLE_RECT, STATIC_BADGES, NUMBER,
        layoutFor, render
    };
})();
