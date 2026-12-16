package com.viromedia.bridge.component;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.Test;

public final class ExternalVideoOffersTest {
    private final ArrayDeque<Runnable> queue = new ArrayDeque<>();
    private final List<Object> received = new ArrayList<>();
    private Object current = new Object();
    private boolean sourceReady = true;
    private final ExternalVideoOffers<Object> offers =
            new ExternalVideoOffers<>(queue::add, () -> current,
                    surface -> sourceReady && received.add(surface));

    private void drain() {
        while (!queue.isEmpty()) queue.remove().run();
    }

    @Test public void queuedAndLateRendererCallbacksCannotReattachAfterDisposal() throws Exception {
        Object old = current;
        Thread renderer = new Thread(() -> offers.onSurfaceReady(old));
        renderer.start();
        renderer.join();
        assertTrue(received.isEmpty());
        offers.clear();
        current = null;
        offers.onSurfaceReady(old);
        drain();
        assertTrue(received.isEmpty());
    }

    @Test public void resizeIgnoresOldTextureAndDeduplicatesReadiness() {
        Object old = current;
        offers.onSurfaceReady(old);
        offers.clear();
        current = new Object();
        offers.offerCurrent();
        offers.onSurfaceReady(current);
        offers.onSurfaceReady(old);
        drain();
        assertEquals(Arrays.asList(current), received);
    }

    @Test public void newProducerCanReuseSurfaceAndRetryAfterMissingSource() {
        sourceReady = false;
        offers.offerCurrent();
        drain();
        assertTrue(received.isEmpty());
        sourceReady = true;
        offers.offerCurrent();
        drain();
        offers.clear();
        offers.offerCurrent();
        offers.clear();
        offers.offerCurrent();
        drain();
        assertEquals(Arrays.asList(current, current), received);
    }
}
