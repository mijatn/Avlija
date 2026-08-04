function formatNum(val) {
    return Number(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function openInvoice(data, date, bills, invoiceNumber) {
    const totalPrice = data.reduce((sum, row) => sum + Number(row.total), 0);
    const now = new Date();
    const time = now.toTimeString().split(' ')[0];

    // Option 1: Print to browser (old way - for testing)
    const html = `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>Račun - Avlija</title>
    <style>
        @page {
            size: 80mm auto;
            margin: 4mm 3mm;
        }

        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }

        body {
            font-family: 'Courier New', monospace;
            font-size: 9pt;
            color: #000;
            background: #fff;
            margin: 0;
            padding: 0;
        }

        .restaurant-name {
            text-align: center;
            font-size: 16pt;
            font-weight: bold;
            letter-spacing: 3px;
            margin: 4px 0 2px 0;
        }

        .restaurant-sub {
            text-align: center;
            font-size: 8pt;
            line-height: 1.4;
        }

        .divider {
            border: none;
            border-top: 1px dashed #000;
            margin: 5px 0;
        }

        .divider-solid {
            border: none;
            border-top: 1px solid #000;
            margin: 5px 0;
        }

        .meta {
            display: flex;
            justify-content: space-between;
            font-size: 8pt;
            line-height: 1.6;
        }

        table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 2px;
            table-layout: fixed;
        }

        th {
            text-align: left;
            padding: 2px 0;
            font-size: 8pt;
            border-bottom: 1px solid #000;
        }

        td {
            padding: 2px 1px;
            font-size: 8pt;
            vertical-align: top;
        }

        td.name { word-wrap: break-word; }

        /* Artikal | Kol | Cena | Ukupno */
        th:first-child,  td:first-child  { width: 40%; }
        th:nth-child(2), td:nth-child(2) { width: 13%; text-align: right; }
        th:nth-child(3), td:nth-child(3) { width: 20%; text-align: right; }
        th:nth-child(4), td:nth-child(4) { width: 27%; text-align: right; }

        th.right, td.right { text-align: right; }

        .total-row {
            display: flex;
            justify-content: space-between;
            font-weight: bold;
            font-size: 11pt;
            margin-top: 4px;
        }

        .footer {
            text-align: center;
            margin-top: 10px;
            font-size: 8pt;
            line-height: 2;
        }

        @media print {
            html, body {
                margin: 0;
            }
        }
    </style>
</head>
<body>
    <div class="restaurant-name">AVLIJA</div>
    <div class="restaurant-sub">Kafana</div>
    <div class="restaurant-sub">Guča, Srbija</div>
    <hr class="divider">
    <div class="meta"><span>Datum:</span><span>${date}</span></div>
    <div class="meta"><span>Vreme:</span><span>${time}</span></div>
    ${invoiceNumber ? `<div class="meta"><span>Broj računa:</span><span>${invoiceNumber}</span></div>` : ''}
    <hr class="divider">
    <table>
        <thead>
            <tr>
                <th>Artikal</th>
                <th class="right">Kol</th>
                <th class="right">Cena</th>
                <th class="right">Ukupno</th>
            </tr>
        </thead>
        <tbody>
            ${data.map(row => `
                <tr>
                    <td class="name">${row.articlecode}.${row.articlename}</td>
                    <td class="right">${formatNum(row.total_qty)}</td>
                    <td class="right">${formatNum(row.total_price)}</td>
                    <td class="right">${formatNum(row.total)}</td>
                </tr>
            `).join('')}
        </tbody>
    </table>
    <hr class="divider-solid">
    <div class="total-row">
        <span>UKUPNO:</span>
        <span>${formatNum(totalPrice)} RSD</span>
    </div>
    <hr class="divider">
    <div class="footer">
        Hvala na poseti!<br>
        ★ Dodjite nam ponovo ★
    </div>
    <script>
        window.onload = function() { window.print(); }
    <\/script>
</body>
</html>`;

    const win = window.open('', '_blank');
    win.document.write(html);
    win.document.close();

    // Option 2: Send to thermal printer via ESC/POS (for Epson TM-T88iV)
    try {
        const printData = {
            items: data,
            total: totalPrice,
            date: date,
            invoiceNumber: invoiceNumber || 0
        };

        const response = await fetch(`${API_BASE}/api/printer/print`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(printData)
        });

        if (response.ok) {
            const blob = await response.blob();
            // Send binary data directly to printer via WebUSB or local printer service
            console.log('ESC/POS data ready for printer:', blob.size, 'bytes');
            // In production, you'd send this to a WebSocket or local printer service
        }
    } catch (err) {
        console.log('Printer endpoint not available, using browser print only');
    }
}

function openInvoiceA4(invoiceNumber, invoiceDate, items, billCount) {
    const totalPrice = items.reduce((sum, r) => sum + Number(r.total || 0), 0);
    const now = new Date();
    const time = now.toTimeString().split(' ')[0];
    const printDate = now.toLocaleDateString('sr-Latn-RS');

    const rows = items.map(r => `
        <tr>
            <td>${r.articlecode}</td>
            <td>${r.articlename}</td>
            <td class="right">${formatNum(r.total_qty)}</td>
            <td class="right">${formatNum(r.total_price)}</td>
            <td class="right">${formatNum(r.total)}</td>
        </tr>
    `).join('');

    const html = `
<!DOCTYPE html>
<html lang="sr-Latn">
<head>
    <meta charset="UTF-8">
    <title>Grupni račun #${invoiceNumber} — Avlija</title>
    <style>
@page {
    size: A4 portrait;
    margin: 10mm;
}

* {
    box-sizing: border-box;
}

html,
body {
    margin: 0;
    padding: 0;
    background: #fff;
    font-family: Helvetica, Arial, sans-serif;
    color: #000;
}

/* Printable area */
.page {
    width: 190mm;          /* 210 - 2×10mm */
    margin: 0 auto;
    padding: 0 10mm;       /* extra 1 cm inside */
}

.header {
    text-align: center;
    margin-bottom: 10px;
}

.restaurant-name {
    font-size: 30pt;
    font-weight: bold;
    letter-spacing: 5px;
    margin: 0;
}

.restaurant-sub {
    margin-top: 4px;
    font-size: 11pt;
}

.divider {
    border: 0;
    border-top: 2px solid #000;
    margin: 14px 0;
}

.meta-block {
    display: flex;
    justify-content: space-between;
    font-size: 11pt;
    margin-bottom: 6px;
}

.label {
    color: #555;
    font-weight: bold;
}

.section-title {
    font-size: 15pt;
    font-weight: bold;
    margin: 18px 0 10px;
    border-bottom: 1px solid #000;
    padding-bottom: 4px;
}

table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
}

th,
td {
    border: 1px solid #666;
    padding: 6px;
    font-size: 10pt;
    vertical-align: top;
}

th {
    background: #f2f2f2;
}

.right {
    text-align: right;
}

tfoot td {
    font-weight: bold;
    font-size: 11pt;
}

.footer {
    margin-top: 25px;
    text-align: center;
    font-size: 10pt;
    color: #555;
}

@media print {

    html,
    body {
        width: 210mm;
        height: 297mm;
    }

    .page {
        width: 190mm;
        margin: 0 auto;
    }
}
    </style>
</head>
<body>
    <div class="page">
        <div class="restaurant-name">AVLIJA</div>
        <div class="restaurant-sub">Kafana &middot; Guča, Srbija</div>
    </div>
    <hr class="divider">
    <div class="meta-block">
        <span><span class="label">Datum:</span>${invoiceDate}</span>
        <span><span class="label">Vreme štampe:</span>${printDate} ${time}</span>
    </div>
    <div class="meta-block">
        <span><span class="label">Broj računa:</span>#${invoiceNumber}</span>
        <span><span class="label">Broj vezanih računa:</span>${billCount}</span>
    </div>

    <div class="section-title">Specifikacija artikala</div>
    <table>
        <thead>
            <tr>
                <th style="width:12%;">Šifra Artikla</th>
                <th style="width:43%;">Naziv Artikla</th>
                <th class="right" style="width:12%;">Količina</th>
                <th class="right" style="width:15%;">Cena</th>
                <th class="right" style="width:18%;">Ukupno</th>
            </tr>
        </thead>
        <tbody>
            ${rows}
        </tbody>
        <tfoot>
            <tr>
                <td colspan="4" class="right">UKUPNO:</td>
                <td class="right">${formatNum(totalPrice)} RSD</td>
            </tr>
        </tfoot>
    </table>

    <div class="footer">Hvala na poseti!</div>
    <script>
        window.onload = function() { window.print(); }
    <\/script>
</body>
</html>`;

    const win = window.open('', '_blank');
    win.document.write(html);
    win.document.close();
}