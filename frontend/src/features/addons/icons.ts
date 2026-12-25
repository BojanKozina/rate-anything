import {
  Building03Icon, Car01Icon, Cards01Icon, Coffee01Icon, Dice5, DrinkIcon, MountainIcon, MusicNote01Icon, PodcastIcon, PuzzleIcon,
  Restaurant01Icon, Sword01Icon, Ticket01Icon, Tv01Icon
} from '@hugeicons/core-free-icons';
import type { Addon } from './contract';

export const ICON: Record<Addon['icon'], typeof PodcastIcon> = {
  puzzle: PuzzleIcon, car: Car01Icon, cards: Cards01Icon, dice: Dice5, sword: Sword01Icon, podcast: PodcastIcon, music: MusicNote01Icon,
  tv: Tv01Icon, coffee: Coffee01Icon, food: Restaurant01Icon, drink: DrinkIcon, ticket: Ticket01Icon, building: Building03Icon, mountain: MountainIcon
};
