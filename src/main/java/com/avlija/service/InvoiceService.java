package com.avlija.service;

import com.avlija.model.Invoice;
import com.avlija.model.LinkedBill;
import com.avlija.repository.BillRepository;
import com.avlija.repository.InvoiceRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
public class InvoiceService {

    private static final Logger log = LoggerFactory.getLogger(InvoiceService.class);

    private final InvoiceRepository invoiceRepository;
    private final BillRepository billRepository;
    private final BillLockService billLockService;

    public InvoiceService(InvoiceRepository invoiceRepository, BillRepository billRepository, BillLockService billLockService) {
        this.invoiceRepository = invoiceRepository;
        this.billRepository = billRepository;
        this.billLockService = billLockService;
    }

    /**
     * Rejects the save if a bill is reserved by another user or already belongs to another group invoice.
     * The client's reservations are (re)acquired here and held until after commit, so a bill whose
     * reservation expired can't be taken by someone else while this save is in progress.
     */
    private void assertBillsAvailable(List<Integer> billIds, String clientId, Integer invoiceId) {
        assertBillsExist(billIds);
        boolean heldByOthers = clientId != null
                ? !billLockService.tryLockAll(billIds, clientId)
                : !billLockService.lockedByOthers(billIds, null).isEmpty();
        List<Integer> linked = invoiceRepository.findBillIdsLinkedElsewhere(billIds, invoiceId);
        if (heldByOthers || !linked.isEmpty()) {
            log.warn("Rejected save for invoice id={}: bills {} in use by another group (client={})", invoiceId, billIds, clientId);
            List<Integer> held = billLockService.lockedByOthers(billIds, clientId);
            throw new BillInUseException(inUseMessage(billIds, linked, held));
        }
    }

    /**
     * Names the grupni račun a bill is already saved in ("Račun 4 je već u grupnom računu 7 za
     * datum 08.12.2026."). Falls back to the generic in-use text when the bill is only held live
     * by another user, where no grupni račun exists yet to point at.
     */
    private String inUseMessage(List<Integer> billIds, List<Integer> linked, List<Integer> held) {
        for (Integer id : billIds) {
            if (!linked.contains(id)) continue;
            Integer billNum = billRepository.getBillNumberById(id);
            Invoice invoice = invoiceRepository.findInvoiceByBillId(id);
            if (invoice != null && billNum != null) {
                return "Račun " + billNum + " je već u grupnom računu " + invoice.getNumber()
                        + (invoice.getDdate() != null ? " za datum " + fmtDate(invoice.getDdate()) : "") + ".";
            }
        }
        for (Integer id : billIds) {
            if (held.contains(id)) {
                Integer billNum = billRepository.getBillNumberById(id);
                return billNum == null
                        ? "Račun je već u upotrebi u drugom grupnom računu."
                        : "Račun " + billNum + " je već u upotrebi u drugom grupnom računu.";
            }
        }
        return "Račun je već u upotrebi u drugom grupnom računu.";
    }

    /** Same layout as the frontend's fmtDate: dd.MM.yyyy */
    private static String fmtDate(java.time.LocalDate d) {
        return String.format("%02d.%02d.%04d", d.getDayOfMonth(), d.getMonthValue(), d.getYear());
    }

    /**
     * Rejects the save if a bill in the request was reversed (deleted) by the POS while the
     * group was being built. Runs before any lock is taken so nothing is reserved on failure.
     */
    private void assertBillsExist(List<Integer> billIds) {
        if (billIds == null || billIds.isEmpty()) return;
        List<Integer> existing = billRepository.findExistingBillIds(billIds);
        List<Integer> missing = new ArrayList<>();
        for (Integer id : billIds) {
            if (!existing.contains(id)) missing.add(id);
        }
        if (!missing.isEmpty()) {
            log.warn("Rejected save: bill ids {} were reversed (deleted) by the POS", missing);
            throw new BillReversedException(missing, Collections.<Integer>emptyList());
        }
    }

    /** Number-based variant: a requested number whose bill row is gone was reversed by the POS. */
    private void assertBillsExistByNumbers(String targetDate, int waiterId, List<Integer> billNumbers, String racunDate) {
        if (billNumbers == null || billNumbers.isEmpty()) return;
        List<Integer> existing = billRepository.findExistingBillNumbers(targetDate, waiterId, billNumbers, racunDate);
        List<Integer> missing = new ArrayList<>();
        for (int num : billNumbers) {
            if (!existing.contains(num)) missing.add(num);
        }
        if (!missing.isEmpty()) {
            log.warn("Rejected save: bill numbers {} were reversed (deleted) by the POS (date={} waiter={})",
                    missing, targetDate, waiterId);
            throw new BillReversedException(Collections.<Integer>emptyList(), missing);
        }
    }

    /** Releases after the transaction commits: before that, other users' checks can't see the new links. */
    private void releaseAfterCommit(String clientId, List<Integer> billIds) {
        if (clientId == null) return;
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    billLockService.unlock(clientId, billIds);
                }
            });
        } else {
            billLockService.unlock(clientId, billIds);
        }
    }

    public int getNextDailyNumber(String targetDate) {
        int next = invoiceRepository.getNextDailyNumber(targetDate);
        log.debug("Next daily invoice number for {}: {}", targetDate, next);
        return next;
    }

    @Transactional
    public Map<String, Object> saveInvoiceWithBillIds(String targetDate, List<Integer> billIds, double total, String clientId) {
        log.info("Saving invoice for date={} total={} billIds={}", targetDate, total, billIds);
        assertBillsAvailable(billIds, clientId, null);
        int number = invoiceRepository.getNextDailyNumber(targetDate);
        int invoiceId = invoiceRepository.insertInvoice(number, targetDate, total);
        invoiceRepository.linkBills(invoiceId, billIds);
        log.info("Invoice saved: id={} number={} linkedBills={}", invoiceId, number, billIds.size());
        releaseAfterCommit(clientId, billIds);
        Map<String, Object> result = new HashMap<>();
        result.put("id", invoiceId);
        result.put("number", number);
        return result;
    }

    @Transactional
    public void updateInvoiceWithBillIds(int invoiceId, List<Integer> billIds, double total, String clientId) {
        log.info("Updating invoice id={} total={} billIds={}", invoiceId, total, billIds);
        assertBillsAvailable(billIds, clientId, invoiceId);
        invoiceRepository.unlinkBills(invoiceId);
        invoiceRepository.linkBills(invoiceId, billIds);
        invoiceRepository.updateTotal(invoiceId, total);
        log.info("Invoice id={} updated successfully", invoiceId);
        releaseAfterCommit(clientId, billIds);
    }

    @Transactional
    public Map<String, Object> saveInvoiceWithBills(String targetDate, int waiterId, double total, List<Integer> billNumbers) {
        log.info("Saving invoice for date={} waiter={} total={} bills={}", targetDate, waiterId, total, billNumbers);
        assertBillsExistByNumbers(targetDate, waiterId, billNumbers, null);
        int number = invoiceRepository.getNextDailyNumber(targetDate);
        int invoiceId = invoiceRepository.insertInvoice(number, targetDate, total);
        List<Integer> billIds = billRepository.getBillIdsByNumbers(targetDate, waiterId, billNumbers, null);
        invoiceRepository.linkBills(invoiceId, billIds);
        log.info("Invoice saved: id={} number={} linkedBills={}", invoiceId, number, billIds.size());

        Map<String, Object> result = new HashMap<>();
        result.put("id", invoiceId);
        result.put("number", number);
        return result;
    }

    @Transactional
    public void updateInvoiceWithBills(int invoiceId, String targetDate, int waiterId, List<Integer> billNumbers, double total) {
        log.info("Updating invoice id={} date={} waiter={} total={} bills={}", invoiceId, targetDate, waiterId, total, billNumbers);
        assertBillsExistByNumbers(targetDate, waiterId, billNumbers, null);
        invoiceRepository.unlinkBills(invoiceId);
        List<Integer> billIds = billRepository.getBillIdsByNumbers(targetDate, waiterId, billNumbers, null);
        invoiceRepository.linkBills(invoiceId, billIds);
        invoiceRepository.updateTotal(invoiceId, total);
        log.info("Invoice id={} updated successfully", invoiceId);
    }

    @Transactional
    public void deleteInvoice(int invoiceId) {
        log.info("Deleting invoice id={}", invoiceId);
        invoiceRepository.deleteInvoice(invoiceId);
        log.info("Invoice id={} deleted", invoiceId);
    }

    public List<Invoice> listInvoices(String dateFrom, String dateTo, Integer invoiceNumber) {
        log.debug("Listing invoices from={} to={} number={}", dateFrom, dateTo, invoiceNumber);
        List<Invoice> result = invoiceRepository.findByDateRange(dateFrom, dateTo, invoiceNumber);
        log.debug("Found {} invoices", result.size());
        return result;
    }

    public List<LinkedBill> getLinkedBills(int invoiceId) {
        log.debug("Getting linked bills for invoice id={}", invoiceId);
        return invoiceRepository.getLinkedBills(invoiceId);
    }
}