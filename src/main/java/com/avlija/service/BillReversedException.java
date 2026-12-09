package com.avlija.service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Thrown when a request references a bill that no longer exists because the POS reversed
 * (deleted) it while the group invoice was being built. Carries the missing bill ids and,
 * when known (number-based requests), the bill numbers so the client can name them.
 */
public class BillReversedException extends RuntimeException {

    private final List<Integer> missingIds;
    private final List<Integer> missingNumbers;

    public BillReversedException(List<Integer> missingIds, List<Integer> missingNumbers) {
        super(buildMessage(missingIds, missingNumbers));
        this.missingIds = missingIds == null ? Collections.<Integer>emptyList() : missingIds;
        this.missingNumbers = missingNumbers == null ? Collections.<Integer>emptyList() : missingNumbers;
    }

    /** Ids of the bills that no longer exist (unknown for number-based requests). */
    public List<Integer> getMissingIds() {
        return missingIds;
    }

    /** Numbers of the bills that no longer exist (unknown for id-based requests: the row is gone). */
    public List<Integer> getMissingNumbers() {
        return missingNumbers;
    }

    private static String buildMessage(List<Integer> ids, List<Integer> numbers) {
        List<String> labels = new ArrayList<>();
        if (numbers != null && !numbers.isEmpty()) {
            for (Integer num : numbers) labels.add(String.valueOf(num));
        } else if (ids != null) {
            for (Integer id : ids) labels.add("(id " + id + ")");
        }
        if (labels.isEmpty()) {
            return "Račun je storniran i ne može se koristiti.";
        }
        boolean plural = labels.size() > 1;
        return (plural ? "Računi " : "Račun ") + String.join(", ", labels)
                + (plural ? " su stornirani i ne mogu se koristiti." : " je storniran i ne može se koristiti.");
    }
}
