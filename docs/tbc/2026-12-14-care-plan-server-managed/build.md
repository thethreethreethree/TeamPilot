# BUILD - A CARE tenant plan, quota and extension trial are server managed; an admin cannot set them or reset the row

### care-plan-server-managed
read-path: none new
write-path: care_tenant_config, guarded for authenticated and anon