# Contributing

Thanks for helping with Folders. This is a small community mod, so the review bar is relaxed.

## Review bar: relaxed

- Pull requests are welcome without an issue first. Open an issue first only for a big change.
- Add tests when you change logic. A bug fix should come with a test that fails without the fix.
- Keep a pull request to one change.
- A review requests changes only for broken behavior, data loss, security problems or failing CI. Anything else is a comment, and the pull request can merge without it.

## Tests

`npm test` runs `node --test`. There are no dependencies to install. CI runs the tests on every pull request, and they must pass before it merges.

To check the mod itself, run `herdr-app check mods/herdr-folders`.
