# BUILD - The phone app asks for the sign-in code when the database says the session needs one

### Phone sign-in code\nread-path: session change -> rpc rss_mfa_ok -> codeVerdict -> needsCode -> sign-in-code screen -> verifyCode -> listFactors -> challengeAndVerify -> session aal2 -> re-judged -> app.\nwrite-path: none (Supabase auth only).
