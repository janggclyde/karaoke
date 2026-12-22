import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeImgProps {
  value: string;
  className?: string;
  alt?: string;
}

export function QrCodeImg({ value, className = '', alt = 'QR Code' }: QrCodeImgProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    if (!value) return;
    QRCode.toDataURL(value, {
      margin: 1,
      width: 320,
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [value]);

  if (!dataUrl) {
    return <div className={`bg-slate-200 animate-pulse rounded ${className}`} />;
  }
  return <img src={dataUrl} alt={alt} className={className} />;
}
