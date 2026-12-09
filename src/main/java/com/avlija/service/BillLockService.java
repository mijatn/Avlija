package com.avlija.service;

import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;

/**
 * In-memory reservation of bills while a user is building a group invoice, so two users
 * can't select the same bill at the same time. Reservations are held per browser tab
 * (clientId) and expire unless refreshed by a heartbeat. The app runs as a single
 * process, so no shared store is needed; reservations are lost on restart, which is fine
 * because the save path re-checks against the database.
 */
@Service
public class BillLockService {

    static final long TTL_MS = 2 * 60 * 1000L;

    private static final class Lock {
        final String clientId;
        final long expiresAt;

        Lock(String clientId, long expiresAt) {
            this.clientId = clientId;
            this.expiresAt = expiresAt;
        }
    }

    private final ConcurrentHashMap<Integer, Lock> locks = new ConcurrentHashMap<>();

    /** Atomically reserves the bill; true if now held by clientId (also when it already was). */
    public boolean tryLock(int billId, String clientId) {
        long now = System.currentTimeMillis();
        locks.values().removeIf(l -> l.expiresAt <= now);
        Lock result = locks.compute(billId, (id, current) -> {
            if (current == null || current.expiresAt <= now || current.clientId.equals(clientId)) {
                return new Lock(clientId, now + TTL_MS);
            }
            return current;
        });
        return result.clientId.equals(clientId);
    }

    /**
     * Reserves all bills for the client, or none: true if every bill is now held by clientId.
     * Used at save time so a bill whose reservation expired is re-acquired atomically per bill;
     * bills newly taken by this call are given back if another bill is held by someone else.
     */
    public boolean tryLockAll(Collection<Integer> billIds, String clientId) {
        long now = System.currentTimeMillis();
        List<Integer> acquired = new ArrayList<>();
        for (Integer id : billIds) {
            Lock before = locks.get(id);
            boolean alreadyMine = before != null && before.expiresAt > now && before.clientId.equals(clientId);
            if (!tryLock(id, clientId)) {
                unlock(clientId, acquired);
                return false;
            }
            if (!alreadyMine) acquired.add(id);
        }
        return true;
    }

    /** Releases the client's reservations on the given bills, or all of its reservations if billIds is null. */
    public void unlock(String clientId, Collection<Integer> billIds) {
        locks.entrySet().removeIf(e -> e.getValue().clientId.equals(clientId)
                && (billIds == null || billIds.contains(e.getKey())));
    }

    /** Extends every reservation held by the client. */
    public void heartbeat(String clientId) {
        long expiresAt = System.currentTimeMillis() + TTL_MS;
        locks.replaceAll((id, l) -> l.clientId.equals(clientId) ? new Lock(clientId, expiresAt) : l);
    }

    /** Bills among billIds currently reserved by someone other than clientId (clientId may be null). */
    public List<Integer> lockedByOthers(Collection<Integer> billIds, String clientId) {
        long now = System.currentTimeMillis();
        List<Integer> result = new ArrayList<>();
        for (Integer id : billIds) {
            Lock l = locks.get(id);
            if (l != null && l.expiresAt > now && !l.clientId.equals(clientId)) {
                result.add(id);
            }
        }
        return result;
    }
}
