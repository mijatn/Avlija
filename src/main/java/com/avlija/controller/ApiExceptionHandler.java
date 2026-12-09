package com.avlija.controller;

import com.avlija.service.BillInUseException;
import com.avlija.service.BillReversedException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

@RestControllerAdvice
public class ApiExceptionHandler {

    @ExceptionHandler(BillInUseException.class)
    public ResponseEntity<Map<String, Object>> handleBillInUse(BillInUseException e) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(Collections.<String, Object>singletonMap("message", e.getMessage()));
    }

    /**
     * A bill in the request was reversed (deleted) by the POS. The client maps the ids back to
     * bill numbers via its local selection, since the server can no longer read the row.
     */
    @ExceptionHandler(BillReversedException.class)
    public ResponseEntity<Map<String, Object>> handleBillReversed(BillReversedException e) {
        Map<String, Object> body = new HashMap<>();
        body.put("message", e.getMessage());
        body.put("missing_bill_ids", e.getMissingIds());
        body.put("missing_bill_numbers", e.getMissingNumbers());
        return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
    }
}
