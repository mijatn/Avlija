package com.avlija.service;

/** Thrown when a bill is reserved by another user or already linked to another group invoice. */
public class BillInUseException extends RuntimeException {

    public BillInUseException(String message) {
        super(message);
    }
}
