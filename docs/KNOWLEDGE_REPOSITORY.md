# Knowledge Repository

Ready CIAS employees can open **Office > Knowledge Repository**, share a file and description, search file titles, download resources, and explicitly acknowledge reading other employees' files. Acknowledgments record the employee ID and server timestamp; repeated clicks keep the original receipt. The author can inspect read/pending status for active employees. New employees join the pending list when their directory account becomes active; historical receipts from inactive employees remain separately available. Opening or downloading a file does not count as acknowledgment.

Files support PDF, Word (.doc/.docx), Excel (.xls/.xlsx), PowerPoint (.ppt/.pptx), text, CSV, JPG and PNG, up to 20 MB each. Downloads use attachments, rather than rendering uploaded active content in the app. The system validates extension, declared MIME type, object metadata and size; it does not perform antivirus scanning or prove that someone has read or understood a document.

## Storage and permissions

Migration `202611190078_knowledge_repository.sql` creates `knowledge_files`, `knowledge_acknowledgements`, and the private `cias-knowledge` bucket. Existing disabled attachment storage (`cias-private`) stays disabled. Ready staff can read published repository records. Unfinished uploads belong only to their uploader, and cannot be acknowledged. Publication verifies the uploaded object, records an activity entry, and creates one linked notification per other active employee.

All writes use permission-checked RPCs with a fixed search path and restricted grants. Clients cannot forge uploader IDs, timestamps or receipts. Storage writes are scoped to a reserved path owned by the caller, and row locks serialize upload/discard against publication. There is no authenticated storage UPDATE policy: published files cannot be overwritten or deleted by employees. To revise a resource, archive it and share a new file; the new file starts its own acknowledgment history. Authors and users with the existing `notices:manage` capability can archive/restore files. Archiving disables downloads and new acknowledgments while retaining the file and receipts.

Interrupted uploads remain visible to their uploader under **Finish your uploads**. Publish an already-completed upload, or discard the unfinished object/reservation and retry. A lost publication response never triggers automatic deletion of a potentially shared file.

Repository files and acknowledgments are retained by the existing workspace reset, whose scope lists the older modules explicitly. The reset confirmation now discloses this. There is no permanent repository purge in this milestone. Private storage consumes the existing Supabase project's storage allowance; no additional service or dependency is introduced.

## Deployment

1. Apply migration 078 to the intended Supabase project **before** deploying the frontend. For the CIAS project, from this workspace:

   ```powershell
   npx --yes supabase@2.122.1 link --project-ref nhemwaqdybzhzekydjtm
   npx --yes supabase@2.122.1 db push
   ```

   The push also applies any earlier pending migrations; review the listed migrations and use the intended project. Keep database credentials in the CLI, never in Vite variables.
2. The migration creates the private bucket and policies. Do not make it public. If your project's global Storage upload limit is below 20 MB, increase it to at least 20 MB or uploads above that global limit will fail.
3. Redeploy the frontend on Vercel with the existing `VITE_SUPABASE_URL` and public anon/publishable key. No new environment variable or Edge Function is required. Files upload directly to Supabase Storage, so they do not pass through Vercel functions.
4. Test with two real employee accounts: upload, read/download, acknowledge, inspect the author's receipts, then archive/restore. Verify notification deep links and signed-out denial. Test phone/tablet downloads on actual devices.

## Local verification

With Docker/Supabase running, apply `npm run supabase:migrate`, start the app on port 5182, then run `npm run test:knowledge`. `CIAS_APP_URL` can override the local app URL. The test refuses remote app/database hosts, creates temporary users/files, and removes only test-owned data through the Storage API and service client.

The suite covers upload ownership and privacy, file validation, publication completeness, immutable content, concurrent publication/discard, inactive/gated accounts, unique acknowledgment timestamps, notifications, archive/restore permissions, interrupted upload cleanup, browser upload/download/acknowledgment, reload persistence, title search, owner actions, and 320/390/1440 layouts/dark mode. Unit validation runs with `npm test`; TypeScript and production bundling run with `npm run build`.
