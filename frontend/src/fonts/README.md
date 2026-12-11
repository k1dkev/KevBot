# Bundled fonts

DM Sans and DM Mono are sourced from the Google Fonts repository at commit
`0971bed9ebd93c249db44ee5a31ec097da47fe24`. Both are distributed under the
SIL Open Font License; the complete license accompanies each family.

- [DM Sans source](https://github.com/google/fonts/tree/0971bed9ebd93c249db44ee5a31ec097da47fe24/ofl/dmsans)
- [DM Mono source](https://github.com/google/fonts/tree/0971bed9ebd93c249db44ee5a31ec097da47fe24/ofl/dmmono)

The sans file is variable (used at weights 300–600); the mono files cover
weights 400 and 500. Bundling them avoids a network fetch during builds.
