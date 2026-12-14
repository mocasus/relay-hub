import { AnimatePresence, motion } from 'motion/react';
import {
  blur,
  rotate,
  scale,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import { Moon, Sun } from 'lucide-react';
import type { ThemeMode } from '../App';

interface ThemeIconSwapProps {
  theme: ThemeMode;
  className?: string;
}

/**
 * Animate UI Sun ↔ Moon icon swap using `transition.spin`, `rotate.icon` (90°),
 * `scale.icon` (0.5), and `blur.icon` (2px). Collapses rotation/scale under reduced motion.
 */
export function ThemeIconSwap({ theme, className = 'h-3.5 w-3.5' }: ThemeIconSwapProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const { transition } = useMotionTokens();

  return (
    <span className="relative inline-flex items-center justify-center">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={theme}
          initial={
            prefersReducedMotion
              ? { opacity: 0, filter: blur.icon }
              : { opacity: 0, scale: scale.icon, rotate: -rotate.icon, filter: blur.icon }
          }
          animate={
            prefersReducedMotion
              ? { opacity: 1, filter: 'blur(0px)', transition: transition.swap }
              : { opacity: 1, scale: 1, rotate: 0, filter: 'blur(0px)', transition: transition.spin }
          }
          exit={
            prefersReducedMotion
              ? { opacity: 0, filter: blur.icon, transition: transition.swap }
              : {
                  opacity: 0,
                  scale: scale.icon,
                  rotate: rotate.icon,
                  filter: blur.icon,
                  transition: transition.spin,
                }
          }
          className="inline-flex items-center justify-center"
        >
          {theme === 'dark' ? <Sun className={className} /> : <Moon className={className} />}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
