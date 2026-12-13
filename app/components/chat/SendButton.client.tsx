import { AnimatePresence, cubicBezier, motion } from 'framer-motion';

interface SendButtonProps {
  show: boolean;
  isStreaming?: boolean;
  disabled?: boolean;
  onClick?: (event: React.MouseEvent<HTMLButtonElement, MouseEvent>) => void;
  onImagesSelected?: (images: File[]) => void;
}

const customEasingFn = cubicBezier(0.4, 0, 0.2, 1);

export const SendButton = ({ show, isStreaming, disabled, onClick }: SendButtonProps) => {
  return (
    <AnimatePresence>
      {show ? (
        <motion.button
          className="absolute flex justify-center items-center gap-1.5 top-[14px] right-[14px] px-3.5 h-[36px] nova-gradient-btn rounded-xl text-xs font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          transition={{ ease: customEasingFn, duration: 0.17 }}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
          disabled={disabled}
          aria-label={isStreaming ? 'Stop generation' : 'Send message'}
          title={isStreaming ? 'Stop generation' : 'Send message'}
          onClick={(event) => {
            event.preventDefault();

            if (!disabled) {
              onClick?.(event);
            }
          }}
        >
          {!isStreaming ? (
            <>
              <span className="i-ph:paper-plane-tilt-fill text-sm" />
              <span>Run</span>
            </>
          ) : (
            <>
              <span className="i-ph:stop-circle-bold text-base" />
              <span>Stop</span>
            </>
          )}
        </motion.button>
      ) : null}
    </AnimatePresence>
  );
};
