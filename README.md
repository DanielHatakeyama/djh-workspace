# Workspace

Named clips: paste something on one device, copy it on another. Private, at https://workspace.danielhatakeyama.com

- `public/`: the page. `src/index.js`: saving and loading. `src/auth.js`: checks the Cloudflare Access login on every request.
- Text is in Cloudflare D1 (database `workspace`), up to 1.5 MB a clip. Image files are in KV (binding `IMAGES`), up to 25 MB each, and are not in the backup below.

      alias w='nix run nixpkgs#wrangler --'
      w deploy                                          # put it live by hand; a push to main does this and the migrations
      w d1 migrations apply workspace --remote          # after adding a migration
      w d1 export workspace --remote --output backup.sql
