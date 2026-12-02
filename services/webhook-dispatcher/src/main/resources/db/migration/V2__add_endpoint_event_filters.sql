ALTER TABLE webhooks.webhook_endpoints
    ADD COLUMN subscribed_events VARCHAR(500) NULL;
