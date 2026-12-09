// Shared utilities for Avlija desktop and mobile

function formatNum(val) {
    return parseFloat(val).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function fmtDate(dateStr) {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-');
    return `${d}.${m}.${y}`;
}

// ── MODAL ──────────────────────────────────────────────────────
function showModal(message, icon) {
    document.getElementById('modalMessage').textContent = message;
    document.getElementById('modalIcon').textContent = icon || '⚠️';
    document.getElementById('modalOverlay').classList.add('visible');
    const ok = document.querySelector('#modalOverlay .modal-btn');
    if (ok) ok.focus();
}
function closeModal() {
    document.getElementById('modalOverlay').classList.remove('visible');
}

// ── CONFIRM MODAL ──────────────────────────────────────────────
let confirmResolve = null;

function showConfirm(message, okLabel = 'Obriši', icon = '🗑') {
    document.getElementById('confirmMessage').textContent = message;
    document.getElementById('confirmIcon').textContent = icon;
    document.getElementById('confirmOk').textContent = okLabel;
    document.getElementById('confirmOverlay').classList.add('visible');
    document.getElementById('confirmOk').focus();
    return new Promise(resolve => { confirmResolve = resolve; });
}
function closeConfirm(result) {
    document.getElementById('confirmOverlay').classList.remove('visible');
    if (confirmResolve) { confirmResolve(result); confirmResolve = null; }
}

// Dialog accessibility: announce modals as dialogs and let Esc dismiss the topmost visible one.
document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.modal-box').forEach(box => {
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-modal', 'true');
    });
});
document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const open = id => { const el = document.getElementById(id); return el && el.classList.contains('visible'); };
    if (open('confirmOverlay')) closeConfirm(false);
    else if (open('modalOverlay')) closeModal();
    else if (open('billPickerOverlay') && typeof closeBillPicker === 'function') closeBillPicker();
    else if (open('waiterPickerOverlay') && typeof closeWaiterPicker === 'function') closeWaiterPicker();
});

// ── UNSAVED WORK ───────────────────────────────────────────────
// Page scripts redefine this (later script wins): true while the user holds selected, unsaved bills.
function hasSelectedBills() { return false; }

window.addEventListener('beforeunload', e => {
    if (!hasSelectedBills()) return;
    e.preventDefault();
    e.returnValue = '';   // required by some browsers to show the native "leave site?" prompt
});

// ── BILL RESERVATION ───────────────────────────────────────────
// Reserves bills on the server while a group is being built, so two users can't pick the
// same bill. The id is per browser tab; the server expires reservations without a heartbeat.
const CLIENT_ID = (() => {
    let id = sessionStorage.getItem('avlijaClientId');
    if (!id) {
        id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
            : Date.now().toString(36) + Math.random().toString(36).slice(2);
        sessionStorage.setItem('avlijaClientId', id);
    }
    return id;
})();

const BILL_IN_USE_MSG = num => `Račun ${num} je već u upotrebi u drugom grupnom računu.`;

// True when the server rejected the request because a bill was reversed (deleted) by the POS
function isReversedRejection(data) {
    if (!data) return false;
    return (Array.isArray(data.missing_bill_ids) && data.missing_bill_ids.length > 0) ||
           (Array.isArray(data.missing_bill_numbers) && data.missing_bill_numbers.length > 0);
}

// Message for reversed bills, naming them. The server can't read the numbers of bills it no
// longer has (the row is gone), so the caller's local entries map the ids back to numbers.
function reversedMsg(data, entries) {
    const nums = [];
    (data.missing_bill_numbers || []).forEach(n => nums.push(n));
    (data.missing_bill_ids || []).forEach(id => {
        const hit = (entries || []).find(e => e.id === id);
        nums.push(hit ? hit.number : '#' + id);
    });
    const uniq = Array.from(new Set(nums));
    if (uniq.length === 0) return 'Račun je storniran i ne može se koristiti.';
    if (uniq.length === 1) return `Račun ${uniq[0]} je storniran i ne može se koristiti.`;
    return `Računi ${uniq.join(', ')} su stornirani i ne mogu se koristiti.`;
}

// true = reserved by this client, false = held by another user; throws on network/server error
async function lockBill(billId) {
    const res = await fetch(`${API_BASE}/bills/lock?bill_id=${billId}&client_id=${CLIENT_ID}`, { method: 'POST' });
    if (res.status === 409) return false;
    if (!res.ok) throw new Error('lock failed: ' + res.status);
    return true;
}

// Releases this client's reservations on the given bill ids (all of them if ids is omitted)
function unlockBills(ids) {
    if (ids && ids.length === 0) return;
    const params = new URLSearchParams({ client_id: CLIENT_ID });
    (ids || []).forEach(id => params.append('bill_ids', id));
    fetch(`${API_BASE}/bills/unlock?${params}`, { method: 'POST', keepalive: true }).catch(() => {});
}

// Keep reservations alive only while the user is active in this tab. An open but idle tab stops
// sending heartbeats, so its reservations expire on the server (2 min TTL) and the bills free up.
// Saving re-acquires the reservations and is rejected if someone else took the bill meanwhile.
const IDLE_LIMIT_MS = 5 * 60 * 1000;
const IDLE_WARN_MS = 4 * 60 * 1000;   // warn one minute before heartbeats stop
let lastActivity = Date.now();

// Banner telling an idle user that their selected bills are about to be released
const idleBanner = (() => {
    const el = document.createElement('div');
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.style.cssText = 'display:none;position:fixed;top:0;left:0;right:0;z-index:2000;padding:10px 16px;' +
        'background:#fff3cd;color:#6d4c00;border-bottom:2px solid #ffb300;font:bold 14px sans-serif;text-align:center;';
    document.addEventListener('DOMContentLoaded', () => document.body.appendChild(el));
    return el;
})();

function updateIdleBanner() {
    const idle = Date.now() - lastActivity;
    if (!hasSelectedBills() || idle < IDLE_WARN_MS) { idleBanner.style.display = 'none'; return; }
    idleBanner.textContent = idle < IDLE_LIMIT_MS
        ? 'Zbog neaktivnosti rezervacija odabranih računa uskoro prestaje. Kliknite bilo gde da je zadržite.'
        : 'Rezervacija odabranih računa je istekla zbog neaktivnosti. Računi se ponovo proveravaju pri čuvanju.';
    idleBanner.style.display = 'block';
}
setInterval(updateIdleBanner, 10000);

function sendHeartbeat() {
    fetch(`${API_BASE}/bills/heartbeat?client_id=${CLIENT_ID}`, { method: 'POST' }).catch(() => {});
}

['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach(ev =>
    window.addEventListener(ev, () => {
        const wasWarned = idleBanner.style.display !== 'none';
        lastActivity = Date.now();
        if (wasWarned) { idleBanner.style.display = 'none'; sendHeartbeat(); }
    }, { passive: true }));

setInterval(() => {
    if (Date.now() - lastActivity > IDLE_LIMIT_MS) return;
    sendHeartbeat();
}, 60000);

window.addEventListener('pagehide', () => {
    navigator.sendBeacon(`${API_BASE}/bills/unlock?client_id=${CLIENT_ID}`);
});
