package com.viromedia.bridge.component;

import java.util.concurrent.Executor;
import java.util.function.Predicate;
import java.util.function.Supplier;

/** Only onSurfaceReady can be called by the renderer. All state stays on the UI thread. */
final class ExternalVideoOffers<T> {
    private final Executor ui;
    private final Supplier<T> current;
    private final Predicate<T> offer;
    private T provided;

    ExternalVideoOffers(Executor ui, Supplier<T> current, Predicate<T> offer) {
        this.ui = ui;
        this.current = current;
        this.offer = offer;
    }

    void onSurfaceReady(T surface) {
        // Queue prop-triggered offers too. React may replace the key and class
        // in either order within one transaction. Never use a stale producer.
        ui.execute(() -> {
            if (surface != null && surface != provided && surface == current.get()
                    && offer.test(surface)) {
                provided = surface;
            }
        });
    }

    void offerCurrent() {
        T surface = current.get();
        if (surface != null) onSurfaceReady(surface);
    }

    /** A source switch can offer the same Surface to a different producer. */
    void clear() {
        provided = null;
    }
}
