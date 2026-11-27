import Image from 'next/image';

export function BrandLogo({ size = 'header' }: { size?: 'header' | 'footer' }) {
  return (
    <Image
      className={`brand-logo brand-logo--${size}`}
      src="/brand/lumio-logo.png"
      alt="Lumio"
      width={832}
      height={240}
      loading="eager"
      unoptimized
    />
  );
}
