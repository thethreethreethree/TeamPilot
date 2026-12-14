# BUILD - The customer widget and inbound email stop reading a failed database read as unknown, zero or not found

### care-widget-fail-loud
read-path: support_messages, support_conversations, care_tenant_config, files, profiles
write-path: support_conversations routing_method on a failed load read