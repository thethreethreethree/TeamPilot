# BUILD - Managers download a marked clip as an MP3, cut on the server

### Clip download\nread-path: RemoteCallPanel -> GET download?kind=clip -> parseClipRange -> manager + RLS + tree -> recording_trims/restores -> activeTrims -> overlapsTrim -> signAssetUrl -> cutClip(ffmpegArgs) -> MP3 attachment; audit with the range.\nwrite-path: audit_log only.
