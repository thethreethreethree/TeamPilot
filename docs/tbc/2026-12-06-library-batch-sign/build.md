# BUILD - The library signs every item's audio in one storage request instead of one per item

### Library batch sign\nread-path: library GET -> items -> signAssetUrls(paths) (one createSignedUrls) -> audioUrl per item.\nwrite-path: none.
