-- Night audit 1 is open (closingttime NULL) and is the one the app picks for 2026-12-08.
INSERT INTO dbo.nightaudit (id, ddate, closingttime) VALUES (1, DATE '2026-12-08', NULL);
INSERT INTO dbo.nightaudit (id, ddate, closingttime) VALUES (2, DATE '2026-12-07', TIMESTAMP '2026-12-07 23:59:00');

INSERT INTO dbo.article (id, code, name) VALUES (1, 'A1', 'Pivo');
INSERT INTO dbo.article (id, code, name) VALUES (2, 'A2', 'Cevapi');

-- Waiters 1 and 2, bills 1..30 each (ids 1..60), all on 2026-12-08.
INSERT INTO dbo.bill (id, "number", ddate, total, waiterid, nightauditid)
SELECT x, ((x - 1) % 30) + 1, DATE '2026-12-08', 1000, ((x - 1) / 30) + 1, 1 FROM SYSTEM_RANGE(1, 60);

-- Every bill: 2 beers at 200 and 1 cevapi at 600 = 1000.
INSERT INTO dbo.billdetails (billid, articleid, articlename, quantity, price)
SELECT x, 1, 'Pivo', 2, 200 FROM SYSTEM_RANGE(1, 60);
INSERT INTO dbo.billdetails (billid, articleid, articlename, quantity, price)
SELECT x, 2, 'Cevapi', 1, 600 FROM SYSTEM_RANGE(1, 60);
