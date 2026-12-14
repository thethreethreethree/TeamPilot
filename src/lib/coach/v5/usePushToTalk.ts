"use client";

import { useCallback, useRef, useState } from "react";

/**
 * Hold to speak (voice practice, 0538): records while held, hands the audio over on release. The microphone is opened
 * per hold and closed after it, so it is never left listening between lines. A refused or missing microphone is said,
 * never a silent dead button.
 */
export function usePushToTalk(onAudio: (audio: Blob) => void) {
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  const start = useCallback(async () => {
    if (rec.current) return;
    setMicError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMicError("This browser can't record. Type your lines instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      chunks.current = [];
      r.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.current.push(e.data);
      };
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks.current, { type: r.mimeType || "audio/webm" });
        rec.current = null;
        setRecording(false);
        if (blob.size > 0) onAudio(blob);
      };
      rec.current = r;
      r.start();
      setRecording(true);
    } catch {
      setMicError("Couldn't use your microphone. Allow it in the browser, or type your lines.");
    }
  }, [onAudio]);

  const stop = useCallback(() => {
    if (rec.current && rec.current.state !== "inactive") rec.current.stop();
  }, []);

  return { recording, micError, start, stop };
}
