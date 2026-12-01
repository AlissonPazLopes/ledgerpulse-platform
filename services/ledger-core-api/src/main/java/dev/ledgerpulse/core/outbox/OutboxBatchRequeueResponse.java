package dev.ledgerpulse.core.outbox;

import java.util.List;
import java.util.UUID;

public record OutboxBatchRequeueResponse(
        int requeuedCount,
        List<UUID> eventIds
) {
}
