    document.getElementById('modalOverlay').addEventListener('click', function(e) {
        if (e.target === this) closeModal();
    });
    document.getElementById('confirmOverlay').addEventListener('click', function(e) {
        if (e.target === this) closeConfirm(false);
    });
    document.getElementById('waiterPickerOverlay').addEventListener('click', function(e) {
        if (e.target === this) closeWaiterPicker();
    });
    document.getElementById('billPickerOverlay').addEventListener('click', function(e) {
        if (e.target === this) closeBillPicker();
    });

    async function openWaiterPicker() {
        const date = document.getElementById('kasDate').value;
        if (!date) { showModal('Prvo izaberite datum kase.', 'ℹ️'); return; }
        const list = document.getElementById('waiterPickerList');
        document.getElementById('waiterPickerDate').textContent = fmtDate(date);
        list.innerHTML = '<span style="color:#999;font-size:13px;">Učitavanje…</span>';
        document.getElementById('waiterPickerOverlay').classList.add('visible');
        try {
            const res = await fetch(`${API_BASE}/bills/waiters?target_date=${date}`);
            const data = await res.json();
            list.innerHTML = '';
            if (!data.waiters || data.waiters.length === 0) {
                list.innerHTML = '<span style="color:#999;font-size:13px;">Nema konobara sa računima za ovaj datum.</span>';
                return;
            }
            data.waiters.forEach(w => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'bill-tag';
                b.style.cursor = 'pointer';
                b.style.background = '#e8f0fe';
                b.textContent = w;
                b.onclick = () => {
                    document.getElementById('waiterId').value = w;
                    closeWaiterPicker();
                };
                list.appendChild(b);
            });
        } catch (err) {
            list.innerHTML = '<span style="color:#c00;font-size:13px;">Greška pri učitavanju konobara.</span>';
        }
    }

    function closeWaiterPicker() {
        document.getElementById('waiterPickerOverlay').classList.remove('visible');
    }

    let billPickerData = [];

    async function openBillPicker() {
        const date = document.getElementById('kasDate').value;
        const waiterId = document.getElementById('waiterId').value.trim();
        if (!date) { showModal('Prvo izaberite datum kase.', 'ℹ️'); return; }
        if (!waiterId) { showModal('Prvo unesite ili izaberite konobara.', 'ℹ️'); return; }
        document.getElementById('billPickerDate').textContent = fmtDate(date);
        document.getElementById('billPickerWaiter').textContent = waiterId;
        const list = document.getElementById('billPickerList');
        list.innerHTML = '<span style="color:#999;font-size:13px;">Učitavanje…</span>';
        document.getElementById('billPickerOverlay').classList.add('visible');
        await loadBillPicker(true);
        // Keep the list current while it's open: other users take and free bills all the time
        clearInterval(billPickerTimer);
        billPickerTimer = setInterval(() => loadBillPicker(false), BILL_PICKER_REFRESH_MS);
    }

    let billPickerTimer = null;
    const BILL_PICKER_REFRESH_MS = 10000;

    // Fetches the bills (with availability) for the picker's date/waiter and redraws it.
    // A silent refresh keeps the old list on a network error instead of replacing it with an error.
    async function loadBillPicker(reportError) {
        const date = document.getElementById('kasDate').value;
        const waiterId = document.getElementById('waiterId').value.trim();
        const list = document.getElementById('billPickerList');
        try {
            const res = await fetch(`${API_BASE}/bills/by-waiter?target_date=${date}&waiter_id=${waiterId}&client_id=${CLIENT_ID}`);
            const data = await res.json();
            billPickerData = data.bills || [];
            renderBillPicker();
        } catch (err) {
            if (reportError) list.innerHTML = '<span style="color:#c00;font-size:13px;">Greška pri učitavanju računa.</span>';
        }
    }

    window.addEventListener('focus', () => {
        if (document.getElementById('billPickerOverlay').classList.contains('visible')) loadBillPicker(false);
    });

    function renderBillPicker() {
        const list = document.getElementById('billPickerList');
        list.innerHTML = '';
        if (!billPickerData.length) {
            list.innerHTML = '<span style="color:#999;font-size:13px;">Nema računa za izabrani datum i konobara.</span>';
            return;
        }
        billPickerData.forEach(bill => {
            const num = bill.number;
            const total = bill.total;
            const invNum = bill.invoice_number;
            const inSelection = billEntries.some(e => e.number === num);
            const inInvoice = invNum !== null && invNum !== undefined && !inSelection;
            const inUse = bill.locked === true && !inSelection;   // reserved by another user right now
            const linkedElsewhere = inInvoice || inUse;

            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'bill-tag';
            b.style.cursor = linkedElsewhere ? 'not-allowed' : 'pointer';
            b.style.flexDirection = 'column';
            b.style.alignItems = 'flex-start';
            b.style.minWidth = '95px';
            b.style.padding = '6px 10px';
            b.style.lineHeight = '1.35';
            b.style.gap = '0';

            let label = `<span style="font-weight:bold;font-size:14px;">${num}</span>`;
            if (total != null) label += `<span style="opacity:.75;font-size:12px;font-weight:normal;">${formatNum(total)}</span>`;
            if (inSelection) {
                label += `<span style="font-size:11px;color:#1b5e20;font-weight:normal;">✓ dodan</span>`;
                b.style.background = '#c8e6c9';
                b.style.borderColor = '#66bb6a';
                b.style.color = '#1b5e20';
            } else if (linkedElsewhere) {
                label += inInvoice
                    ? `<span style="font-size:11px;color:#c62828;font-weight:normal;">u #${invNum}</span>`
                    : `<span style="font-size:11px;color:#e65100;font-weight:normal;">u upotrebi</span>`;
                b.title = inInvoice ? `Već u grupnom računu #${invNum}` : 'Račun trenutno koristi drugi korisnik';
                b.style.background = '#f5f5f5';
                b.style.borderColor = '#ddd';
                b.style.color = '#999';
                b.disabled = true;
            }
            b.innerHTML = label;
            if (!linkedElsewhere) b.onclick = () => onBillPickerClick(bill);
            list.appendChild(b);
        });
    }

    async function onBillPickerClick(bill) {
        const num = bill.number;
        const inSelection = billEntries.some(e => e.number === num);
        if (inSelection) {
            await removeBill(num);
            renderBillPicker();
            return;
        }
        document.getElementById('billInput').value = num;
        await addBill();
        await loadBillPicker(false);   // also picks up anything that changed while the user was clicking
    }

    function closeBillPicker() {
        clearInterval(billPickerTimer);
        document.getElementById('billPickerOverlay').classList.remove('visible');
    }

    function switchTab(name, btn) {
        document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.getElementById('tab-' + name).classList.add('active');
        btn.classList.add('active');
    }

    // ── TAB 1: GRUPNI RAČUNI ───────────────────────────────────────
    let billNumbers = [];   // display only
    let billEntries = [];   // [{id, waiterId, number}]
    let invoiceSaved = false;
    let lastData = [];
    let lastDate = '';
    let lastBills = '';
    let currentInvoiceNumber = null;

    function showError(msg) {
        const el = document.getElementById('errorMsg');
        el.textContent = msg; el.style.display = 'block';
    }
    function clearError() {
        const el = document.getElementById('errorMsg');
        el.textContent = ''; el.style.display = 'none';
    }

    // When the Konobar field is left with a number typed, check that the waiter actually
    // has bills on the selected Datum Kase and say so if not:
    // "Konobar 99 nema račune za datum 09.08.2025."
    async function validateWaiter() {
        const input = document.getElementById('waiterId');
        const waiter = input.value.trim();
        const date = document.getElementById('kasDate').value;
        if (!waiter || isNaN(waiter) || !date) return;
        const msg = `Konobar ${waiter} nema račune za datum ${fmtDate(date)}.`;
        try {
            const res = await fetch(`${API_BASE}/bills/waiters?target_date=${date}`);
            const data = await res.json();
            if (input.value.trim() !== waiter) return;   // edited again while waiting: that blur wins
            const el = document.getElementById('errorMsg');
            if ((data.waiters || []).includes(parseInt(waiter, 10))) {
                if (el.textContent.startsWith('Konobar ')) clearError();
            } else {
                showError(msg);
            }
        } catch (err) { /* connection problem: don't block the operator */ }
    }

    function clearBills() {
        unlockBills(billEntries.map(e => e.id));
        billNumbers = []; billEntries = []; lastData = []; invoiceSaved = false;
        const rb = document.getElementById('resultBody');
        if (rb) rb.innerHTML = '';
        ['saveBtn', 'printBtn'].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.style.display = 'none';
                el.disabled = false;
                if (id === 'saveBtn') { el.textContent = '💾 Sačuvaj'; el.style.background = '#6a1b9a'; }
            }
        });
        renderTags(); clearError();
    }

    function resetState() {
        clearBills();
        currentInvoiceNumber = null;
        const invNum = document.getElementById('invoiceNumber');
        if (invNum) invNum.textContent = '—';
    }

    // True while the user holds bills that aren't saved yet (used for confirms and the leave-page prompt)
    function hasSelectedBills() { return billEntries.length > 0 && !invoiceSaved; }

    const UNSAVED_MSG = 'Odabrani računi nisu sačuvani i biće odbačeni. Želite li da nastavite?';

    async function onNoviClick() {
        if (hasSelectedBills() && !(await showConfirm(UNSAVED_MSG, 'Nastavi', '❓'))) return;
        // A new grouping always starts on the CURRENT business day: re-read the open
        // night audit in case it rolled over while this page stayed open.
        try {
            const res = await fetch(`${API_BASE}/bills/active-audit`);
            const data = await res.json();
            if (data.date) {
                const kasEl = document.getElementById('kasDate');
                kasEl.value = data.date;
                kasEl.dataset.prev = data.date;
                document.getElementById('pregledDate').value = data.date;
            }
        } catch (err) {}
        createNewInvoice();
    }

    async function onDateChange() {
        const kasEl = document.getElementById('kasDate');
        if (hasSelectedBills() && !(await showConfirm(UNSAVED_MSG, 'Nastavi', '❓'))) {
            kasEl.value = kasEl.dataset.prev || kasEl.value;   // keep the old date and the selection
            return;
        }
        kasEl.dataset.prev = kasEl.value;
        document.getElementById('waiterId').value = '';
        createNewInvoice(true);
    }

    async function loadMaxDate() {
        const kasEl = document.getElementById('kasDate');
        try {
            const res = await fetch(`${API_BASE}/bills/active-audit`);
            const data = await res.json();
            if (data.date) {
                kasEl.value = data.date;
                document.getElementById('pregledDate').value = data.date;
            }
        } catch (err) {}
        if (!kasEl.value) {
            try {
                const res = await fetch(`${API_BASE}/bills/max-date`);
                const data = await res.json();
                if (data.max_date) {
                    const d = data.max_date.split('T')[0];
                    kasEl.value = d;
                    document.getElementById('pregledDate').value = d;
                }
            } catch (err) {}
        }
        if (!kasEl.value) kasEl.value = new Date().toISOString().split('T')[0];
        kasEl.dataset.prev = kasEl.value;
        await createNewInvoice(true);
    }

    async function createNewInvoice(silent = false) {
        const date = document.getElementById('kasDate').value;
        resetState();
        try {
            const res = await fetch(`${API_BASE}/invoice/next-number?target_date=${date}`);
            const data = await res.json();
            currentInvoiceNumber = data.number;
            document.getElementById('invoiceNumber').textContent = `#${currentInvoiceNumber}`;
        } catch (err) {
            if (!silent) showModal("Greška pri učitavanju broja računa.", "⚠️");
        }
    }

    // Enter — or Tab while a bill number is typed — adds the bill, exactly like
    // clicking "+ Dodaj". Tab on an empty/invalid field still moves focus so the
    // keyboard isn't trapped in the input.
    function handleBillKey(e) {
        if (e.key === 'Enter') { e.preventDefault(); addBill(); return; }
        if (e.key === 'Tab') {
            const val = document.getElementById('billInput').value.trim();
            if (val && !isNaN(val)) { e.preventDefault(); addBill(); }
        }
    }

    async function addBill() {
        const input = document.getElementById('billInput');
        const val = input.value.trim();
        if (!val || isNaN(val)) return;
        const num = parseInt(val);
        if (billEntries.some(e => e.number === num)) {
            showError(`Račun ${num} je već dodan.`);
            input.value = ''; input.focus(); return;
        }

        const date = document.getElementById('kasDate').value;
        const waiterId = document.getElementById('waiterId').value.trim();
        if (!waiterId) { showError('Unesite ID konobara.'); return; }
        const params = new URLSearchParams();
        params.append("target_date", date);
        params.append("waiter_id", waiterId);
        params.append("bill_numbers", num);

        try {
            const valRes = await fetch(`${API_BASE}/bills/validate?${params}`);
            const valData = await valRes.json();
            if (valData.missing.length > 0) {
                showError(`Račun ${num} nije pronađen za datum ${fmtDate(date)} konobar ${waiterId}.`);
            } else {
                const linkRes = await fetch(`${API_BASE}/bills/check-linked?target_date=${date}&waiter_id=${waiterId}&bill_number=${num}`);
                const linkData = await linkRes.json();
                if (linkData.invoice_number !== null) {
                    showError(`Račun ${num} je već u grupnom računu ${linkData.invoice_number} za datum ${fmtDate(date)}.`);
                } else {
                    const resolveRes = await fetch(`${API_BASE}/bills/resolve?target_date=${date}&waiter_id=${waiterId}&bill_number=${num}`);
                    const resolveData = await resolveRes.json();
                    if (!(await lockBill(resolveData.id))) {
                        showError(BILL_IN_USE_MSG(num));
                    } else {
                        billEntries.push({ id: resolveData.id, waiterId: parseInt(waiterId), number: num });
                        billNumbers.push(num);
                        clearError();
                        renderTags(); await refreshSummary();
                    }
                }
            }
        } catch (err) { showModal("Greška pri konekciji na API.", "🔌"); }
        input.value = ''; input.focus();
    }

    async function removeBill(num) { unlockBills(billEntries.filter(e => e.number === num).map(e => e.id)); billNumbers = billNumbers.filter(n => n !== num); billEntries = billEntries.filter(e => e.number !== num); renderTags(); await refreshSummary(); }

    // Drops bills the POS reversed (deleted) from the current group and re-renders, so a
    // rejected save/print doesn't leave the user stuck with a bill that no longer exists.
    // Returns the number of dropped bills.
    function dropReversedBills(missingIds) {
        const ids = new Set(missingIds || []);
        const dropped = billEntries.filter(e => ids.has(e.id));
        if (dropped.length === 0) return 0;
        unlockBills(dropped.map(e => e.id));
        billEntries = billEntries.filter(e => !ids.has(e.id));
        billNumbers = billEntries.map(e => e.number);
        renderTags();
        return dropped.length;
    }

    // Same for the pregled (edit) selection; returns the number of dropped bills.
    function dropReversedPregled(missingIds) {
        const ids = new Set(missingIds || []);
        const dropped = pregledBillEntries.filter(e => ids.has(e.id));
        if (dropped.length === 0) return 0;
        unlockBills(dropped.map(e => e.id));
        pregledBillEntries = pregledBillEntries.filter(e => !ids.has(e.id));
        pregledBillNumbers = pregledBillEntries.map(e => e.number);
        renderPregledTags();
        return dropped.length;
    }

    function renderTags() {
        const c = document.getElementById('billTags');
        c.innerHTML = '';
        if (billNumbers.length === 0) { c.innerHTML = '<span class="bill-tags-empty">Nema odabranih računa</span>'; return; }
        billEntries.forEach(e => {
            const tag = document.createElement('div');
            tag.className = 'bill-tag';
            tag.innerHTML = `${e.number}<small style="opacity:.7"> k${e.waiterId}</small> <span class="remove" role="button" tabindex="0" aria-label="Ukloni račun ${e.number}" onclick="removeBill(${e.number})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();removeBill(${e.number});}">×</span>`;
            c.appendChild(tag);
        });
    }

    async function refreshSummary() {
        document.getElementById('resultBody').innerHTML = '';
        document.getElementById('saveBtn').style.display = 'none';
        document.getElementById('printBtn').style.display = 'none';
        if (billEntries.length === 0) { return; }

        const date = document.getElementById('kasDate').value;
        const params = new URLSearchParams();
        billEntries.forEach(e => params.append("bill_ids", e.id));

        try {
            const response = await fetch(`${API_BASE}/bills/summary-by-ids?${params}`);
            const data = await response.json();
            if (!response.ok) {
                if (isReversedRejection(data)) {
                    const msg = reversedMsg(data, billEntries);
                    const dropped = dropReversedBills(data.missing_bill_ids);
                    showError(msg);
                    if (dropped > 0) await refreshSummary();   // rebuild for the remaining bills
                } else {
                    showError((data && data.message) || 'Greška pri učitavanju sažetka računa.');
                }
                return;
            }
            lastData = data;
            lastDate = fmtDate(date);
            lastBills = billEntries.map(e => e.number).join(', ');

            const body = document.getElementById('resultBody');
            body.innerHTML = '';
            data.forEach(row => {
                body.innerHTML += `<tr><td>${row.articlecode ?? ''}</td><td>${row.articlename}</td><td>${formatNum(row.total_qty)}</td><td>${formatNum(row.total_price)}</td><td>${formatNum(row.total)}</td></tr>`;
            });
            const grandTotal = data.reduce((sum, r) => sum + Number(r.total), 0);
            body.innerHTML += `<tr style="font-weight:bold;border-top:2px solid #aaa;"><td colspan="4" style="text-align:right;">UKUPNO:</td><td>${formatNum(grandTotal)}</td></tr>`;
            document.getElementById('saveBtn').style.display = 'inline-block';
            document.getElementById('printBtn').style.display = 'inline-block';
        } catch (err) { showModal("Greška pri konekciji na API.", "🔌"); }
    }

    async function saveInvoice() {
        if (lastData.length === 0) { showError('Nema podataka za snimanje.'); return; }
        const grandTotal = lastData.reduce((sum, r) => sum + Number(r.total), 0);
        const date = document.getElementById('kasDate').value;
        const saveBtn = document.getElementById('saveBtn');
        saveBtn.disabled = true;
        saveBtn.textContent = '...';
        try {
            const params = new URLSearchParams();
            params.append("target_date", date);
            params.append("total", grandTotal);
            params.append("client_id", CLIENT_ID);
            billEntries.forEach(e => params.append("bill_ids", e.id));
            const res = await fetch(`${API_BASE}/invoice/save-by-ids?${params}`, { method: 'POST' });
            const invoiceData = await res.json();
            if (!res.ok) {
                saveBtn.disabled = false;
                saveBtn.textContent = '💾 Sačuvaj';
                if (isReversedRejection(invoiceData)) {
                    const msg = reversedMsg(invoiceData, billEntries);
                    const dropped = dropReversedBills(invoiceData.missing_bill_ids);
                    showError(msg);
                    if (dropped > 0) await refreshSummary();   // rebuild for the remaining bills
                } else {
                    showError((invoiceData && invoiceData.message) || 'Greška pri snimanju računa.');
                }
                return;
            }
            currentInvoiceNumber = invoiceData.number;
            document.getElementById('invoiceNumber').textContent = `#${currentInvoiceNumber}`;
            // Show success, lock save, wait for Novi
            saveBtn.textContent = '✔ Sačuvano';
            saveBtn.style.background = '#2e7d32';
            invoiceSaved = true;
        } catch (err) {
            console.error("Could not save invoice:", err);
            saveBtn.disabled = false;
            saveBtn.textContent = '💾 Sačuvaj';
        }
    }

async function printInvoice() {
    if (!invoiceSaved) await saveInvoice();
    if (!invoiceSaved) return;

    // Reload summary from the saved bill IDs to ensure it matches the A4 print
    const params = new URLSearchParams();
    billEntries.forEach(e => params.append("bill_ids", e.id));

    try {
        const res = await fetch(`${API_BASE}/bills/summary-by-ids?${params}`);
        const summary = await res.json();
        if (!res.ok) {
            if (isReversedRejection(summary)) {
                const msg = reversedMsg(summary, billEntries);
                const dropped = dropReversedBills(summary.missing_bill_ids);
                showError(msg);
                if (dropped > 0) await refreshSummary();
            } else {
                showModal((summary && summary.message) || 'Greška pri učitavanju računa za štampu.', '⚠️');
            }
            return;
        }

        openInvoiceA4(
            currentInvoiceNumber,
            lastDate,
            summary,
            billEntries.length
        );
    } catch (err) {
        console.error("printInvoice error:", err);
        showModal("Greška pri učitavanju računa za štampu.", "⚠️");
    }
}

    // ── TAB 2: PREGLED RAČUNA ──────────────────────────────────────
    let selectedInvoice = null;
    let pregledBillNumbers = [];
    let pregledBillEntries = [];  // [{id, waiterId, number}]
    let editMode = false;

    async function loadPregled() {
        const date = document.getElementById('pregledDate').value;
        const numVal = document.getElementById('pregledNumber').value.trim();
        const errEl = document.getElementById('pregledError');
        errEl.style.display = 'none';
        document.getElementById('billsSection').style.display = 'none';
        document.getElementById('pregledTableWrap').style.display = 'none';
        selectedInvoice = null;

        if (!date) { errEl.textContent = 'Molimo unesite datum.'; errEl.style.display = 'block'; return; }

        try {
            const params = new URLSearchParams();
            params.append("date_from", date);
            params.append("date_to", date);
            if (numVal) params.append("invoice_number", numVal);

            const res = await fetch(`${API_BASE}/invoice/list?${params}`);
            const data = await res.json();
            const body = document.getElementById('pregledBody');
            body.innerHTML = '';

            if (data.length === 0) {
                body.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#999;">Nema pronađenih računa.</td></tr>';
            } else {
                data.forEach(row => {
                    const tr = document.createElement('tr');
                    tr.className = 'clickable';
                    tr.innerHTML = `<td>${row.number}</td><td>${fmtDate(row.ddate)}</td><td>${formatNum(row.total || 0)}</td><td>${row.paid ? '✔' : '—'}</td>`;
                    tr.onclick = () => selectInvoice(row, tr);
                    body.appendChild(tr);
                });
            }
            document.getElementById('pregledTableWrap').style.display = 'block';

            // If only one result, auto-select it
            if (data.length === 1) selectInvoice(data[0], body.querySelector('tr'));

        } catch (err) { errEl.textContent = 'Greška pri učitavanju računa.'; errEl.style.display = 'block'; }
    }

    async function selectInvoice(invoice, tr) {
        // Highlight row
        document.querySelectorAll('#pregledBody tr').forEach(r => r.classList.remove('selected'));
        tr.classList.add('selected');
        selectedInvoice = invoice;
        editMode = false;

        // Load linked bills
        try {
            const res = await fetch(`${API_BASE}/invoice/${invoice.id}/bills-detail`);
            const bills = await res.json();

            document.getElementById('billsSectionTitle').textContent = `Grupni račun #${invoice.number} — ${fmtDate(invoice.ddate)}`;

            const body = document.getElementById('billsBody');
            body.innerHTML = '';
            unlockBills(pregledBillEntries.map(e => e.id));
            pregledBillNumbers = [];
            pregledBillEntries = [];

            if (bills.length === 0) {
                body.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#999;">Nema vezanih računa.</td></tr>';
            } else {
                bills.forEach(b => {
                    pregledBillNumbers.push(b.number);
                    pregledBillEntries.push({ id: b.id, waiterId: b.waiterid, number: b.number });
                    body.innerHTML += `<tr><td>${b.number}</td><td>${fmtDate(b.ddate)}</td><td>${b.waiterid || '—'}</td><td>${formatNum(b.total || 0)}</td></tr>`;
                });
            }

            // Pre-fill waiter from first linked bill
            const pregledWaiterEl = document.getElementById('pregledWaiterId');
            if (pregledWaiterEl && bills.length > 0 && bills[0].waiterid) {
                pregledWaiterEl.value = bills[0].waiterid;
            }

            renderPregledTags();
            document.getElementById('editBillsPanel').classList.remove('visible');
            document.getElementById('pregledActions').classList.add('visible');
            document.getElementById('billsSection').style.display = 'block';

            // Load summary data for printing using IDs — no waiter needed
            if (pregledBillEntries.length > 0) {
                const params = new URLSearchParams();
                pregledBillEntries.forEach(e => params.append("bill_ids", e.id));
                const summaryRes = await fetch(`${API_BASE}/bills/summary-by-ids?${params}`);
                const summaryData = await summaryRes.json();
                if (summaryRes.ok) {
                    pregledLastData = summaryData;
                    pregledLastDate = fmtDate(invoice.ddate.toString().split('T')[0]);
                } else {
                    pregledLastData = [];
                    if (isReversedRejection(summaryData)) {
                        const msg = reversedMsg(summaryData, pregledBillEntries);
                        dropReversedPregled(summaryData.missing_bill_ids);
                        showModal(msg, '⚠️');
                    } else {
                        showModal((summaryData && summaryData.message) || 'Greška pri učitavanju računa za štampu.', '⚠️');
                    }
                }
            }

        } catch (err) { console.error('selectInvoice error:', err); showModal("Greška pri učitavanju vezanih računa: " + err.message, "⚠️"); }
    }

    function toggleEditBills() {
        editMode = !editMode;
        const panel = document.getElementById('editBillsPanel');
        if (editMode) {
            panel.classList.add('visible');
            renderPregledTags();
        } else {
            panel.classList.remove('visible');
        }
    }

    // Same as the main input: Enter or Tab (with a number typed) = "+ Dodaj".
    function handlePregledBillKey(e) {
        if (e.key === 'Enter') { e.preventDefault(); addPregledBill(); return; }
        if (e.key === 'Tab') {
            const val = document.getElementById('pregledBillInput').value.trim();
            if (val && !isNaN(val)) { e.preventDefault(); addPregledBill(); }
        }
    }

    // Inline message under the edit-bills inputs (empty text hides it)
    function showPregledEditError(msg) {
        const el = document.getElementById('pregledEditError');
        el.textContent = msg; el.style.display = msg ? 'block' : 'none';
    }

    async function addPregledBill() {
        const input = document.getElementById('pregledBillInput');
        const val = input.value.trim();
        if (!val || isNaN(val)) return;
        const num = parseInt(val);
        if (pregledBillEntries.some(e => e.number === num)) { input.value = ''; input.focus(); return; }

        const date = selectedInvoice.ddate.split('T')[0];
        const waiterId = document.getElementById('pregledWaiterId').value.trim();
        if (!waiterId) { showPregledEditError('Unesite ID konobara.'); return; }
        const params = new URLSearchParams();
        params.append("target_date", date);
        params.append("waiter_id", waiterId);
        params.append("bill_numbers", num);

        try {
            const valRes = await fetch(`${API_BASE}/bills/validate?${params}`);
            const valData = await valRes.json();
            if (valData.missing.length > 0) {
                showPregledEditError(`Račun ${num} nije pronađen za datum ${fmtDate(date)} konobar ${waiterId}.`);
            } else {
                const linkRes = await fetch(`${API_BASE}/bills/check-linked?target_date=${date}&waiter_id=${waiterId}&bill_number=${num}`);
                const linkData = await linkRes.json();
                if (linkData.invoice_number !== null && linkData.invoice_number !== selectedInvoice.number) {
                    showPregledEditError(`Račun ${num} je već u grupnom računu ${linkData.invoice_number} za datum ${fmtDate(date)}.`);
                } else {
                    const resolveRes = await fetch(`${API_BASE}/bills/resolve?target_date=${date}&waiter_id=${waiterId}&bill_number=${num}`);
                    const resolveData = await resolveRes.json();
                    if (!(await lockBill(resolveData.id))) {
                        showPregledEditError(BILL_IN_USE_MSG(num));
                    } else {
                        showPregledEditError('');
                        pregledBillEntries.push({ id: resolveData.id, waiterId: parseInt(waiterId), number: num });
                        pregledBillNumbers.push(num);
                        renderPregledTags();
                    }
                }
            }
        } catch (err) { showModal("Greška pri konekciji na API.", "🔌"); }
        input.value = ''; input.focus();
    }

    function removePregledBill(num) {
        unlockBills(pregledBillEntries.filter(e => e.number === num).map(e => e.id));
        pregledBillNumbers = pregledBillNumbers.filter(n => n !== num);
        pregledBillEntries = pregledBillEntries.filter(e => e.number !== num);
        renderPregledTags();
    }

    function renderPregledTags() {
        const c = document.getElementById('pregledBillTags');
        c.innerHTML = '';
        if (pregledBillEntries.length === 0) { c.innerHTML = '<span class="bill-tags-empty">Nema odabranih računa</span>'; return; }
        pregledBillEntries.forEach(e => {
            const tag = document.createElement('div');
            tag.className = 'bill-tag';
            tag.innerHTML = `${e.number}<small style="opacity:.7"> k${e.waiterId}</small> <span class="remove" onclick="removePregledBill(${e.number})">×</span>`;
            c.appendChild(tag);
        });
    }

    let pregledLastData = [];
    let pregledLastDate = '';

    async function pregledSave() {
        if (!selectedInvoice) return false;
        if (pregledBillEntries.length === 0) { showModal('Nema odabranih računa.', '📋'); return false; }

        try {
            const params = new URLSearchParams();
            pregledBillEntries.forEach(e => params.append("bill_ids", e.id));
            const summaryRes = await fetch(`${API_BASE}/bills/summary-by-ids?${params}`);
            const summaryData = await summaryRes.json();
            if (!summaryRes.ok) {
                if (isReversedRejection(summaryData)) {
                    const msg = reversedMsg(summaryData, pregledBillEntries);
                    dropReversedPregled(summaryData.missing_bill_ids);
                    showPregledEditError(msg);
                } else {
                    showPregledEditError((summaryData && summaryData.message) || 'Greška pri učitavanju sažetka računa.');
                }
                return false;
            }
            const grandTotal = summaryData.reduce((sum, r) => sum + Number(r.total), 0);

            const saveParams = new URLSearchParams();
            saveParams.append("invoice_id", selectedInvoice.id);
            saveParams.append("total", grandTotal);
            saveParams.append("client_id", CLIENT_ID);
            pregledBillEntries.forEach(e => saveParams.append("bill_ids", e.id));
            const updateRes = await fetch(`${API_BASE}/invoice/update-by-ids?${saveParams}`, { method: 'POST' });
            const updateData = await updateRes.json();
            if (!updateRes.ok) {
                if (isReversedRejection(updateData)) {
                    const msg = reversedMsg(updateData, pregledBillEntries);
                    dropReversedPregled(updateData.missing_bill_ids);
                    showPregledEditError(msg);
                } else {
                    showPregledEditError((updateData && updateData.message) || 'Greška pri snimanju računa.');
                }
                return false;
            }

            pregledLastData = summaryData;
            pregledLastDate = fmtDate(selectedInvoice.ddate.split('T')[0]);
            await loadPregled();
            const s = document.getElementById('pregledSuccess');
            s.textContent = '✔ Račun sačuvan.';
            s.style.display = 'block';
            setTimeout(() => { s.style.display = 'none'; }, 3000);
            return true;

        } catch (err) { console.error("Greška pri snimanju:", err); return false; }
    }

    async function pregledPrint() {
        if (!selectedInvoice) return;
        if (pregledBillEntries.length === 0) { showModal('Nema odabranih računa.', '📋'); return; }
        if (editMode && !(await pregledSave())) return;

        try {
            const params = new URLSearchParams();
            pregledBillEntries.forEach(e => params.append("bill_ids", e.id));
            const res = await fetch(`${API_BASE}/bills/summary-by-ids?${params}`);
            const summary = await res.json();
            if (!res.ok) {
                if (isReversedRejection(summary)) {
                    const msg = reversedMsg(summary, pregledBillEntries);
                    dropReversedPregled(summary.missing_bill_ids);
                    showModal(msg, '⚠️');
                } else {
                    showModal((summary && summary.message) || 'Greška pri učitavanju računa za štampu.', '⚠️');
                }
                return;
            }
            const invoiceDate = fmtDate(selectedInvoice.ddate.toString().split('T')[0]);
            openInvoiceA4(selectedInvoice.number, invoiceDate, summary, pregledBillEntries.length);
        } catch (err) {
            console.error('pregledPrint error:', err);
            showModal('Greška pri učitavanju računa za štampu.', '⚠️');
        }
    }

    async function deleteInvoice() {
        if (!selectedInvoice) return;
        const confirmed = await showConfirm('Jeste li sigurni da želite da obrišete ceo grupni račun?');
        if (!confirmed) return;
        try {
            const res = await fetch(`${API_BASE}/invoice/${selectedInvoice.id}`, { method: 'DELETE' });
            if (res.ok) {
                document.getElementById('billsSection').style.display = 'none';
                document.getElementById('pregledActions').classList.remove('visible');
                selectedInvoice = null;
                pregledBillNumbers = [];
                await loadPregled();
            } else {
                showModal('Greška pri brisanju računa.', '❌');
            }
        } catch (err) { console.error("Greška pri brisanju:", err); }
    }

    loadMaxDate();
