import { Atom, Clapperboard, Cpu, Flame, Gamepad2, HeartPulse, Hourglass, Leaf, MapPin, Music, Orbit, Palette, Scale, Sigma, Swords, Trophy, Utensils, BookText, Sparkles, type LucideProps } from "lucide-react";

const ICONS: Record<string, React.ComponentType<LucideProps>> = {
  space: Orbit,
  matter: Atom,
  life: Leaf,
  maths: Sigma,
  medicine: HeartPulse,
  tech: Cpu,
  history: Hourglass,
  war: Swords,
  politics: Scale,
  food: Utensils,
  words: BookText,
  music: Music,
  screen: Clapperboard,
  games: Gamepad2,
  art: Palette,
  faith: Flame,
  sport: Trophy,
  places: MapPin,
};

export function TopicIcon({ topic, ...props }: { topic: string } & LucideProps) {
  const Icon = ICONS[topic] ?? Sparkles;
  return <Icon {...props} />;
}
