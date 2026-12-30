import { useRef } from 'react';

import { cn } from '@/lib/utils.ts';
import { takeTypedDigits } from '@/shared/app/typed-digits.ts';
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from '@/shared/components/ui/input-otp.tsx';

export interface TotpCodeInputProps {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  className?: string;
  testId?: string;
  'aria-label'?: string;
  /** When true, plays a brief shake animation (e.g. after a wrong code). */
  shake?: boolean;
  /** `numeric` for TOTP/MFA; `alphanumeric` for passwordless email sign-in codes. */
  charset?: 'numeric' | 'alphanumeric';
}

/**
 * What a code box lets in: 0–9 and the Arabic, Persian and Devanagari digits, which it writes as
 * 0–9. The box compiles its pattern without the `u` flag, so the scripts are named, not `\p{Nd}`.
 */
const TYPED_DIGITS = String.raw`0-9\u0660-\u0669\u06f0-\u06f9\u0966-\u096f`;

/**
 * Six-character OTP entry — shadcn Input OTP with 3+3 grouping, paste support,
 * and optional auto-submit via {@link onComplete}.
 */
export function TotpCodeInput({
  value,
  onChange,
  onComplete,
  disabled,
  invalid,
  id,
  className,
  testId = 'totp-code',
  'aria-label': ariaLabel,
  shake,
  charset = 'numeric',
}: TotpCodeInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pattern =
    charset === 'alphanumeric' ? `^[a-zA-Z${TYPED_DIGITS}]+$` : `^[${TYPED_DIGITS}]+$`;
  const inputMode = charset === 'alphanumeric' ? 'text' : 'numeric';

  return (
    <InputOTP
      ref={inputRef}
      id={id}
      maxLength={6}
      value={value}
      onChange={(typed) => {
        onChange(inputRef.current ? takeTypedDigits(inputRef.current) : typed);
      }}
      onComplete={onComplete}
      disabled={disabled}
      inputMode={inputMode}
      autoComplete="one-time-code"
      pattern={pattern}
      aria-label={ariaLabel}
      data-testid={testId}
      containerClassName={cn('justify-center', shake && 'animate-otp-shake', className)}
    >
      <InputOTPGroup>
        <InputOTPSlot index={0} aria-invalid={invalid} />
        <InputOTPSlot index={1} aria-invalid={invalid} />
        <InputOTPSlot index={2} aria-invalid={invalid} />
      </InputOTPGroup>
      <InputOTPSeparator />
      <InputOTPGroup>
        <InputOTPSlot index={3} aria-invalid={invalid} />
        <InputOTPSlot index={4} aria-invalid={invalid} />
        <InputOTPSlot index={5} aria-invalid={invalid} />
      </InputOTPGroup>
    </InputOTP>
  );
}
