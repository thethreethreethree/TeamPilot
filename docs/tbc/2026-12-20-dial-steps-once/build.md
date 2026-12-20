# BUILD - Each paid step of a phone call happens once

### dial-steps-once
read-path: dial_step_claims by session and step, service role
write-path: one insert per step, append only