package dev.ledgerpulse.webhook.api;

import java.util.List;

public record BatchDlqReplayResponse(
        int requestedLimit,
        int replayedCount,
        int deliveredCount,
        int failedCount,
        List<DlqReplayResponse> results
) {
}
