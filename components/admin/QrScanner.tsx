"use client";

import { ChangeEvent, useEffect, useRef, useState, type RefObject } from "react";
import { createQrReader, readQrFromPhoto } from "@/lib/qr";

/* Why the camera didn't open, and what the coordinator can do about it. */
function cameraProblem(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError") return "Camera access is blocked. Allow the camera for this site in your browser's settings and reload, or take a photo of the QR instead.";
  if (name === "NotFoundError") return "No camera was found on this device. Type the pass code instead.";
  if (name === "NotReadableError") return "Another app is using the camera. Close it and try again, or take a photo of the QR instead.";
  return "The camera couldn't start. Take a photo of the QR instead, or type the pass code.";
}

/* Camera + photo QR reading, shared by the gate and the food counter.
   While paused.current is true the camera stays on but codes are ignored. */
export default function QrScanner({
  paused,
  busy,
  onCode,
  onError,
  onReset,
}: {
  paused: RefObject<boolean>;
  busy: boolean;
  onCode: (value: string) => Promise<void>;
  onError: (message: string) => void;
  /** Clear the previous answer: a new scan is starting. */
  onReset: () => void;
}) {
  const [camera, setCamera] = useState<"off" | "starting" | "on">("off");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [reading, setReading] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const mountedRef = useRef(true);
  const onCodeRef = useRef(onCode);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onCodeRef.current = onCode;
    onErrorRef.current = onError;
  }, [onCode, onError]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const start = async () => {
    onReset();
    if (!navigator.mediaDevices?.getUserMedia) {
      onError("This browser can't open the camera. Open the page in Chrome or Safari, or take a photo of the QR instead.");
      return;
    }
    setCamera("starting");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
      if (!mountedRef.current) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      setStream(s);
      setCamera("on");
    } catch (e) {
      onError(cameraProblem(e));
      setCamera("off");
    }
  };

  const stop = () => {
    setStream(null);
    setCamera("off");
  };

  /* Runs while a stream is open: show it, look for a QR, release the camera at the end. */
  useEffect(() => {
    const video = videoRef.current;
    if (!stream || !video) return;
    let stopped = false;
    let timer = 0;
    video.srcObject = stream;
    video.play().catch(() => undefined);
    createQrReader()
      .then((read) => {
        const tick = async () => {
          if (stopped) return;
          if (!paused.current && video.readyState >= 2) {
            const value = await read(video, video.videoWidth, video.videoHeight).catch(() => null);
            if (value && !stopped && !paused.current) await onCodeRef.current(value);
          }
          if (!stopped) timer = window.setTimeout(tick, 200);
        };
        tick();
      })
      .catch(() => {
        if (!stopped) onErrorRef.current("The scanner couldn't load. Check your connection and reload the page.");
      });
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      video.srcObject = null;
      stream.getTracks().forEach((t) => t.stop());
    };
  }, [stream, paused]);

  const scanPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    onReset();
    setReading(true);
    const value = await readQrFromPhoto(file).catch(() => null);
    input.value = "";
    setReading(false);
    if (value) await onCode(value);
    else onError("No QR code found in that photo. Hold the phone closer and steady, or type the pass code.");
  };

  return (
    <>
      {camera === "on" ? (
        <>
          <div className="ops-scan"><video ref={videoRef} playsInline muted /></div>
          <div className="ops-actions" style={{ justifyContent: "center", marginTop: 12 }}>
            <button className="ops-btn" onClick={stop}>Stop camera</button>
          </div>
        </>
      ) : (
        <button className="ops-btn ops-btn--primary ops-btn--block" onClick={start} disabled={camera === "starting"}>{camera === "starting" ? "Opening camera…" : "📷 Start camera scanner"}</button>
      )}
      <label className="ops-field" style={{ marginTop: 14 }}>
        <span>{reading ? "Reading the photo…" : "Camera not opening? Take a photo of the QR"}</span>
        <input className="ops-input" type="file" accept="image/*" capture="environment" disabled={busy || reading} onChange={scanPhoto} />
      </label>
    </>
  );
}
