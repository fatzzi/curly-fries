import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { tokens, useThemeColors } from '@/theme';

/** Scrollable screen with safe-area padding and keyboard avoidance. */
export function Screen({
  children,
  edges = ['top', 'bottom'],
}: {
  children: ReactNode;
  edges?: ('top' | 'bottom')[];
}) {
  return (
    <SafeAreaView className="flex-1 bg-canvas dark:bg-canvas-dark" edges={edges}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <ScrollView
          contentContainerClassName="gap-4 p-4 pb-8"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" className="text-3xl font-bold text-ink dark:text-ink-dark">
      {children}
    </Text>
  );
}

export function Body({ children, muted = true }: { children: ReactNode; muted?: boolean }) {
  return (
    <Text
      className={
        muted
          ? 'text-base text-ink-muted dark:text-ink-muted-dark'
          : 'text-base text-ink dark:text-ink-dark'
      }
    >
      {children}
    </Text>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return (
    <View className="gap-2 rounded-card border border-[#EADFCB] bg-surface p-4 dark:border-[#3A3126] dark:bg-surface-dark">
      {children}
    </View>
  );
}

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  loading?: boolean;
  disabled?: boolean;
}

export function Button({ title, onPress, variant = 'primary', loading, disabled }: ButtonProps) {
  const inactive = disabled || loading;
  const bg =
    variant === 'primary'
      ? 'bg-fry-400'
      : variant === 'danger'
        ? 'bg-ketchup'
        : 'border border-fry-400 bg-transparent';
  const text =
    variant === 'primary'
      ? 'text-[#2B2118]'
      : variant === 'danger'
        ? 'text-white'
        : 'text-ink dark:text-ink-dark';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={onPress}
      className={`min-h-[48px] items-center justify-center rounded-card px-4 active:opacity-80 ${bg} ${inactive ? 'opacity-50' : ''}`}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'danger' ? '#fff' : tokens.light.ink} />
      ) : (
        <Text className={`text-base font-semibold ${text}`}>{title}</Text>
      )}
    </Pressable>
  );
}

interface FieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string | null;
}

export function TextField({ label, error, ...input }: FieldProps) {
  const colors = useThemeColors();
  return (
    <View className="gap-1">
      <Text className="text-sm font-medium text-ink dark:text-ink-dark">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.inkMuted}
        autoCapitalize="none"
        autoCorrect={false}
        className="min-h-[48px] rounded-card border border-[#EADFCB] bg-surface px-3 text-base text-ink dark:border-[#3A3126] dark:bg-surface-dark dark:text-ink-dark"
        {...input}
      />
      {error ? (
        <Text accessibilityRole="alert" className="text-sm text-ketchup">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="alert" className="text-sm text-ketchup">
      {children}
    </Text>
  );
}
