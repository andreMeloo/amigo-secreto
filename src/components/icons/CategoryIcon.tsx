import type { SVGProps } from 'react';
import {
  Book,
  Cake,
  Candy,
  Coffee,
  Flower2,
  Gamepad2,
  Gift,
  Heart,
  Music,
  PartyPopper,
  Shirt,
  Star,
  Wine,
  type LucideIcon,
} from 'lucide-react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number | string };

/** Chocolate bar, drawn in the Lucide style (24px grid, 2px stroke). */
export function ChocolateIcon({ size = 24, ...props }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M7 3h7l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
      <path d="M5 9h12M5 15h12M11 3v18" />
      <path d="M14 3v3h3" />
    </svg>
  );
}

/** Flip-flop (sandal) in the Lucide style. */
export function FlipFlopIcon({ size = 24, ...props }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M12 2c3.3 0 5 2.6 5 6.5 0 2.6-.8 4.4-1.3 6.6-.5 2.4-.4 6.9-3.7 6.9s-3.2-4.5-3.7-6.9C7.8 12.9 7 11.1 7 8.5 7 4.6 8.7 2 12 2Z" />
      <path d="M12 6.5 8.4 11.2M12 6.5l3.6 4.7" />
      <circle cx="12" cy="6" r=".8" fill="currentColor" />
    </svg>
  );
}

const LUCIDE: Record<string, LucideIcon> = {
  gift: Gift,
  candy: Candy,
  party: PartyPopper,
  book: Book,
  coffee: Coffee,
  wine: Wine,
  shirt: Shirt,
  gamepad: Gamepad2,
  music: Music,
  flower: Flower2,
  cake: Cake,
  star: Star,
  heart: Heart,
};

export function CategoryIcon({ icon, className = 'size-5' }: { icon: string; className?: string }) {
  if (icon === 'chocolate') return <ChocolateIcon className={className} aria-hidden />;
  if (icon === 'flip-flop') return <FlipFlopIcon className={className} aria-hidden />;
  const Icon = LUCIDE[icon] ?? Gift;
  return <Icon className={className} aria-hidden />;
}

const CATEGORY_TINTS = [
  'bg-berry-50 text-berry-600',
  'bg-gold-100 text-gold-800',
  'bg-leaf-50 text-leaf-700',
  'bg-sky-50 text-sky-600',
];

export function CategoryBadgeIcon({ icon, index = 0, large = false }: { icon: string; index?: number; large?: boolean }) {
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-2xl ${CATEGORY_TINTS[index % CATEGORY_TINTS.length]} ${
        large ? 'size-14' : 'size-10'
      }`}
    >
      <CategoryIcon icon={icon} className={large ? 'size-7' : 'size-5'} />
    </span>
  );
}
