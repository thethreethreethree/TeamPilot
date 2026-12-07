# BUILD - A saved clip downloads from the library too, through one shared browser helper

### Library clip download\nread-path: library page -> ClipDownload -> downloadClip -> GET download?kind=clip (route checks access) -> MP3 saved.\nwrite-path: audit_log only (route).
