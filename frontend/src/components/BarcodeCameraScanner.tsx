import { useEffect, useRef, useState } from "react";
import type { IScannerControls } from "@zxing/browser";
import { useLanguage } from "../lib/locale";

interface BarcodeCameraScannerProps {
  onDetected: (value: string) => void;
}

export function BarcodeCameraScanner({ onDetected }: BarcodeCameraScannerProps) {
  const { isEnglish } = useLanguage();
  const [open, setOpen] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!open) return;

    let active = true;
    let controls: IScannerControls | undefined;
    void import("@zxing/browser").then(({ BarcodeFormat, BrowserMultiFormatReader }) => {
      if (!active) return;
      const reader = new BrowserMultiFormatReader();
      reader.possibleFormats = [BarcodeFormat.CODE_128];
      return reader.decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" } } },
        videoRef.current ?? undefined,
        (result) => {
          if (!result || !active) return;
          const value = result.getText();
          if (!value) return;
          active = false;
          controls?.stop();
          setOpen(false);
          onDetected(value);
        },
      ).then((scannerControls) => {
        if (active) {
          controls = scannerControls;
        } else {
          scannerControls.stop();
        }
      });
    }).catch(() => {
      if (active) {
        setCameraError(true);
      }
    });

    return () => {
      active = false;
      controls?.stop();
    };
  }, [open, onDetected]);

  const startScanner = () => {
    setCameraError(false);
    setOpen(true);
  };

  return (
    <div className="space-y-2">
      {open ? (
        <button type="button" onClick={() => setOpen(false)} className="rounded border px-3 py-2 text-sm">{isEnglish ? "Stop camera" : "إيقاف الكاميرا"}</button>
      ) : (
        <button type="button" onClick={startScanner} className="whitespace-nowrap rounded border border-blue-700 px-3 py-2 text-sm text-blue-700 hover:bg-blue-50">{isEnglish ? "Scan with camera" : "مسح بالكاميرا"}</button>
      )}
      {cameraError && <p role="alert" className="text-sm text-red-700">{isEnglish ? "Unable to start the camera. Check permissions and use the page over HTTPS." : "تعذر تشغيل الكاميرا. تحقق من الإذن واستخدم الصفحة عبر HTTPS."}</p>}
      {open && <video ref={videoRef} autoPlay muted playsInline className="w-full max-w-sm rounded border bg-black" aria-label={isEnglish ? "Barcode scanner camera preview" : "معاينة كاميرا مسح الباركود"} />}
    </div>
  );
}
