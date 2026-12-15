# BUILD - Only a company admin changes the company settings, and the module lock is server only

### company-row-admin-only
read-path: the guard reads the caller profile role and status
write-path: companies updates by signed-in people pass the guard or are refused