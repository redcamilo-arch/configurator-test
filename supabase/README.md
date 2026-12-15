# Configurator – online database (Supabase)

1. **supabase.com** → open your project (or *New project*, free).
2. **SQL Editor → New query** → paste `001_accounts.sql` → **Run**.
   (Same as the spare parts portal. If the portal already uses this project, it is already done – running it again is safe.)
3. **New query** → paste `002_configurator.sql` → **Run**.
4. **Authentication → URL Configuration**
   - *Site URL* / *Redirect URLs*: add `https://redcamilo-arch.github.io/configurator-test/`
5. **Project Settings → API**: copy the **Project URL** and the **anon / publishable key** → give them to Claude
   (they go into `supabase-config.js`). Never give the **service_role / secret** key.
6. Open the configurator → *No account yet? Create one* → confirm the e-mail.
7. **SQL Editor**, with your e-mail:
   ```sql
   update public.members set role = 'admin', status = 'active', approved_at = now()
    where email = 'YOUR-EMAIL-HERE';
   ```
8. Sign in → *Copy the demo products (no pictures)* (demo password) or *Start empty*.
9. This computer now has **the original**. Work in Administration; every change is saved on this computer.
   In **Publish** choose a folder (Chrome/Edge) so the original is also a file on the disk, and click **⬆ Publish** to send it online.
   Other computers only see what was published. New pictures are shown before they are uploaded (check: no logo).
10. Other people create an account; you approve them in **Administration → Accounts**.
