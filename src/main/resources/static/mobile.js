    // ── MOBILE SCANNER UI ──────────────────────────────────────────

    let mBillEntries = [];  // [{id, waiterId, number}]
    let mTotal = 0;
    let mSaved = false;
    let mTargetDate = '';
    let mWaiterId = '';

    function mShowError(msg) {
        const el = document.getElementById('mError');
        el.textContent = msg; el.style.display = 'block';
        document.getElementById('mSuccess').style.display = 'none';
    }

    function mClearMessages() {
        document.getElementById('mError').style.display = 'none';
        document.getElementById('mSuccess').style.display = 'none';
    }

    // True while the user holds bills that aren't saved yet (confirms and the leave-page prompt)
    function hasSelectedBills() { return mBillEntries.length > 0 && !mSaved; }

    const UNSAVED_MSG = 'Skenirani računi nisu sačuvani i biće odbačeni. Želite li da nastavite?';

    async function mNovoClick() {
        if (hasSelectedBills() && !(await showConfirm(UNSAVED_MSG, 'Nastavi', '❓'))) return;
        // New grouping = current business day: re-read the open night audit in case
        // it rolled over while this page stayed open (manual date changes go via
        // onKasDateChange → mNovo directly and are left untouched).
        try {
            const res = await fetch(`${API_BASE}/bills/active-audit`);
            const data = await res.json();
            if (data.date) {
                const el = document.getElementById('mKasDate');
                el.value = data.date;
                el.dataset.prev = data.date;
            }
        } catch (err) {}
        mNovo();
    }

    async function onKasDateChange() {
        const el = document.getElementById('mKasDate');
        if (hasSelectedBills() && !(await showConfirm(UNSAVED_MSG, 'Nastavi', '❓'))) {
            el.value = el.dataset.prev || el.value;
            return;
        }
        el.dataset.prev = el.value;
        mNovo();
    }

    function mNovo() {
        unlockBills(mBillEntries.map(e => e.id));
        mBillEntries = []; mTotal = 0; mSaved = false;
        mTargetDate = document.getElementById('mKasDate').value || '';
        mWaiterId = '';
        mRenderTags();
        document.getElementById('mTotalBox').style.display = 'none';
        document.getElementById('mScannedInfo').style.display = 'none';
        const sb = document.getElementById('mSaveBtn');
        sb.style.display = 'none'; sb.disabled = false;
        sb.textContent = '💾 Sačuvaj grupni račun'; sb.style.background = '#6a1b9a';
        mClearMessages();
    }

    async function mAddBill(billNum, date, waiterId) {
        if (mBillEntries.some(e => e.number === billNum)) {
            return { ok: false, msg: `Račun ${billNum} je već dodan.` };
        }

        const params = new URLSearchParams();
        params.append('target_date', mTargetDate);
        params.append('waiter_id', waiterId);
        params.append('bill_numbers', billNum);
        if (date) params.append('racun_date', date);

        try {
            const valRes = await fetch(`${API_BASE}/bills/validate?${params}`);
            const valData = await valRes.json();
            if (valData.missing.length > 0) {
                return { ok: false, msg: `Račun ${billNum} nije pronađen za ${fmtDate(mTargetDate)} konobar ${waiterId}.` };
            }

            const linkRes = await fetch(`${API_BASE}/bills/check-linked?target_date=${mTargetDate}&waiter_id=${waiterId}&bill_number=${billNum}${date ? `&racun_date=${date}` : ''}`);
            const linkData = await linkRes.json();
            if (linkData.invoice_number !== null) {
                return { ok: false, msg: `Račun ${billNum} je već u grupnom računu ${linkData.invoice_number} za datum ${fmtDate(date)}.` };
            }

            const resolveRes = await fetch(`${API_BASE}/bills/resolve?target_date=${mTargetDate}&waiter_id=${waiterId}&bill_number=${billNum}${date ? `&racun_date=${date}` : ''}`);
            const resolveData = await resolveRes.json();
            if (!(await lockBill(resolveData.id))) {
                return { ok: false, msg: BILL_IN_USE_MSG(billNum) };
            }
            mBillEntries.push({ id: resolveData.id, waiterId: parseInt(waiterId), number: billNum });
            mClearMessages();
            mRenderTags();
            await mRefreshTotal();

            return { ok: true };
        } catch(e) {
            return { ok: false, msg: 'Greška pri konekciji na API.' };
        }
    }

    async function mRemoveBill(num) {
        unlockBills(mBillEntries.filter(e => e.number === num).map(e => e.id));
        mBillEntries = mBillEntries.filter(e => e.number !== num);
        mRenderTags();
        await mRefreshTotal();
    }

    // Drops bills the POS reversed (deleted) from the scanned set and re-renders, so a
    // rejected save/total doesn't leave the user stuck with a bill that no longer exists.
    // Returns the number of dropped bills.
    function dropMReversedBills(missingIds) {
        const ids = new Set(missingIds || []);
        const dropped = mBillEntries.filter(e => ids.has(e.id));
        if (dropped.length === 0) return 0;
        unlockBills(dropped.map(e => e.id));
        mBillEntries = mBillEntries.filter(e => !ids.has(e.id));
        mRenderTags();
        return dropped.length;
    }

    function mRenderTags() {
        const c = document.getElementById('mBillTags');
        c.innerHTML = '';
        if (mBillEntries.length === 0) {
            c.innerHTML = '<span class="m-tags-empty">Nema skeniranih računa</span>';
            return;
        }
        mBillEntries.forEach(e => {
            const tag = document.createElement('div');
            tag.className = 'm-tag';
            tag.innerHTML = `${e.number}<small style="opacity:.7"> k${e.waiterId}</small> <span class="remove" role="button" tabindex="0" aria-label="Ukloni račun ${e.number}" onclick="mRemoveBill(${e.number})">×</span>`;
            c.appendChild(tag);
        });
    }

    async function mRefreshTotal() {
        document.getElementById('mTotalBox').style.display = 'none';
        document.getElementById('mSaveBtn').style.display = 'none';
        if (mBillEntries.length === 0) return;

        const params = new URLSearchParams();
        mBillEntries.forEach(e => params.append('bill_ids', e.id));
        try {
            const res = await fetch(`${API_BASE}/bills/summary-by-ids?${params}`);
            const data = await res.json();
            if (!res.ok) {
                if (isReversedRejection(data)) {
                    const msg = reversedMsg(data, mBillEntries);
                    const dropped = dropMReversedBills(data.missing_bill_ids);
                    mShowError(msg);
                    if (dropped > 0) await mRefreshTotal();   // recompute for the remaining bills
                } else {
                    mShowError((data && data.message) || 'Greška pri učitavanju računa.');
                }
                return;
            }
            mTotal = data.reduce((sum, r) => sum + Number(r.total), 0);
            document.getElementById('mTotalValue').textContent = formatNum(mTotal);
            document.getElementById('mTotalBox').style.display = 'block';
            document.getElementById('mSaveBtn').style.display = 'block';
        } catch(e) {}
    }

    async function mSave() {
        if (mSaved) return;
        const kasDate = document.getElementById('mKasDate').value;
        if (!kasDate || !mWaiterId) {
            mShowError('Skenirajte račun prvo.');
            return;
        }
        const btn = document.getElementById('mSaveBtn');
        btn.disabled = true; btn.textContent = '...';
        try {
            const params = new URLSearchParams();
            params.append('target_date', kasDate);
            params.append('total', mTotal);
            params.append('client_id', CLIENT_ID);
            mBillEntries.forEach(e => params.append('bill_ids', e.id));
            const res = await fetch(`${API_BASE}/invoice/save-by-ids?${params}`, { method: 'POST' });
            const data = await res.json();
            if (!res.ok) {
                btn.disabled = false; btn.textContent = '💾 Sačuvaj grupni račun';
                if (isReversedRejection(data)) {
                    const msg = reversedMsg(data, mBillEntries);
                    const dropped = dropMReversedBills(data.missing_bill_ids);
                    mShowError(msg);
                    if (dropped > 0) await mRefreshTotal();   // recompute for the remaining bills
                } else {
                    mShowError((data && data.message) || 'Greška pri snimanju.');
                }
                return;
            }
            btn.textContent = '✔ Sačuvano'; btn.style.background = '#2e7d32';
            mSaved = true;
            const s = document.getElementById('mSuccess');
            s.textContent = `✔ Grupni račun #${data.number} sačuvan!`;
            s.style.display = 'block';
        } catch(e) {
            btn.disabled = false; btn.textContent = '💾 Sačuvaj grupni račun';
            mShowError('Greška pri snimanju.');
        }
    }

    function showModal(msg, icon = '⚠️') {
        document.getElementById('modalIcon').textContent = icon;
        document.getElementById('modalMessage').textContent = msg;
        document.getElementById('modalOverlay').classList.add('visible');
    }

    function closeModal() {
        document.getElementById('modalOverlay').classList.remove('visible');
    }

    function goToDesktop() {
        window.location.href = window.location.origin + '/desktop.html';
    }

    // ── CAMERA SCANNING ────────────────────────────────────────────

    let cameraStream = null;
    let scanAttempt = 0;

    async function startScan() {
        const overlay = document.getElementById('cameraOverlay');
        const video = document.getElementById('cameraVideo');
        const status = document.getElementById('camStatusBar');
        const captureBtn = document.getElementById('captureBtn');

        status.textContent = 'Pokrećem kameru...';
        status.classList.add('visible');
        captureBtn.disabled = true;
        overlay.classList.add('visible');
        scanAttempt = 0;

        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment' }
            });
            video.srcObject = cameraStream;
            video.play();

            await new Promise((resolve) => {
                const check = setInterval(() => {
                    if (video.videoWidth > 0 && video.videoHeight > 0) {
                        clearInterval(check);
                        resolve();
                    }
                }, 100);
                setTimeout(() => { clearInterval(check); resolve(); }, 8000);
            });

            status.classList.remove('visible');
            captureBtn.disabled = false;
        } catch (err) {
            overlay.classList.remove('visible');
            mShowError('Kamera nije dostupna: ' + err.message);
        }
    }

    function closeCamera() {
        if (cameraStream) {
            cameraStream.getTracks().forEach(t => t.stop());
            cameraStream = null;
        }
        scanAttempt = 0;
        document.getElementById('cameraOverlay').classList.remove('visible');
    }

    function captureNext() {
        document.getElementById('camSuccessBar').classList.remove('visible');
        document.getElementById('captureBtn').disabled = false;
    }

    function showScanError(msg) {
        const success = document.getElementById('camSuccessBar');
        const captureBtn = document.getElementById('captureBtn');
        success.style.background = '#c62828';
        success.textContent = '✕ ' + msg;
        success.classList.add('visible');
        setTimeout(() => {
            success.classList.remove('visible');
            success.style.background = '#2e7d32';
        }, 4000);
        captureBtn.disabled = false;
    }

    function handleAddResult(result, billNum) {
        const success = document.getElementById('camSuccessBar');
        const captureBtn = document.getElementById('captureBtn');
        if (result && result.ok) {
            success.style.background = '#2e7d32';
            success.textContent = '✔ Račun #' + billNum + ' dodan — skeniraj sledeći';
            success.classList.add('visible');
            setTimeout(() => success.classList.remove('visible'), 2500);
            captureBtn.disabled = false;
        } else {
            showScanError((result && result.msg) ? result.msg : 'Račun nije dodan.');
        }
    }

    async function captureFrame() {
        const video = document.getElementById('cameraVideo');
        const canvas = document.getElementById('cameraCanvas');
        const status = document.getElementById('camStatusBar');
        const success = document.getElementById('camSuccessBar');
        const captureBtn = document.getElementById('captureBtn');

        captureBtn.disabled = true;
        success.classList.remove('visible');
        status.textContent = '📷 Snimam...';
        status.classList.add('visible');

        if (!video.videoWidth || !video.videoHeight) {
            status.textContent = '✕ Kamera nije spremna';
            status.style.background = 'rgba(180,0,0,0.8)';
            captureBtn.disabled = false;
            return;
        }

        const MAX_W = 800;
        const scale = Math.min(1, MAX_W / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        const base64 = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];

        status.textContent = '🌐 Šaljem Claude...';

        try {
            const res = await fetch(`${API_BASE}/ocr/scan`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ image: base64 })
            });

            status.textContent = '🔍 Obrađujem...';
            const data = await res.json();

            if (data.error) throw new Error(data.error);

            const text = data.text.trim();
            status.classList.remove('visible');

            // Parse: billNum|total|date|waiterId
            const parts = text.split('|').map(p => p.trim());
            const billNum = /^\d+$/.test(parts[0]) ? parseInt(parts[0]) : null;
            const waiterNum = /^\d+$/.test(parts[3]) ? parseInt(parts[3]) : null;

            let scanDate = null;
            if (parts[2] && /^\d{2}\.\d{2}\.\d{4}$/.test(parts[2])) {
                const [dd, mm, yyyy] = parts[2].split('.');
                scanDate = `${yyyy}-${mm}-${dd}`;
            }

            const missing = [];
            if (!billNum) missing.push('broj računa');
            if (!scanDate) missing.push('datum');
            if (!waiterNum) missing.push('konobar ID');

            if (missing.length > 0) {
                scanAttempt++;
                if (scanAttempt >= 3) {
                    scanAttempt = 0;
                    showScanError('Nije moguće pročitati: ' + missing.join(', '));
                } else {
                    status.style.background = 'rgba(150,80,0,0.8)';
                    status.textContent = '⚠ Nedostaje: ' + missing.join(', ') + ' (' + scanAttempt + '/3)';
                    status.classList.add('visible');
                    setTimeout(() => { status.classList.remove('visible'); captureBtn.disabled = false; }, 2000);
                }
                return;
            }

            // Display first scan date/waiter, keep Datum Kase as the target date
            if (!mWaiterId) {
                mWaiterId = String(waiterNum);
                document.getElementById('mScannedDate').textContent = parts[2];
                document.getElementById('mScannedWaiter').textContent = waiterNum;
                document.getElementById('mScannedInfo').style.display = 'block';
            }

            // Add bill
            scanAttempt = 0;
            const result = await mAddBill(billNum, scanDate, String(waiterNum));
            handleAddResult(result, billNum);

        } catch (err) {
            status.style.background = 'rgba(180,0,0,0.8)';
            status.textContent = '✕ ' + err.message;
            status.classList.add('visible');
            captureBtn.disabled = false;
        }
    }

    // Init
    async function mInit() {
        const kasEl = document.getElementById('mKasDate');
        try {
            const res = await fetch(`${API_BASE}/bills/active-audit`);
            const data = await res.json();
            if (data.date) kasEl.value = data.date;
        } catch (err) {}
        if (!kasEl.value) kasEl.value = new Date().toISOString().split('T')[0];
        kasEl.dataset.prev = kasEl.value;
        mNovo();
    }
    mInit();
