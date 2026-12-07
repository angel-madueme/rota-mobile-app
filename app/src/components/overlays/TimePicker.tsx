/**
 * ROTA - TimePicker Component (JS-only M3 24-hour Input Mode)
 * Ported from docs/design-system/components/overlays/DatePicker.jsx (TimePicker).
 * 24-hour input mode only per design-system.md section 6 and N-16.
 * Zero native dependencies required.
 */

import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../theme';
import { Button } from '../actions/Button';

export interface TimePickerProps {
  hours: number;
  minutes: number;
  onChange?: (hours: number, minutes: number) => void;
  headline?: string;
  onCancel?: () => void;
  onConfirm?: (hours: number, minutes: number) => void;
  modal?: boolean;
  open?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

function pad2(n: number): string {
  return String(Math.max(0, Math.trunc(n))).padStart(2, '0');
}

function parseBoundedNumber(raw: string, max: number): number | null {
  const digits = raw.replace(/\D/g, '');
  if (!digits) {
    return null;
  }
  const parsed = Number.parseInt(digits, 10);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > max) {
    return null;
  }
  return parsed;
}

export function TimePicker(props: TimePickerProps): React.ReactElement | null {
  if (props.modal && !props.open) {
    return null;
  }
  const remountKey = props.modal
    ? `${props.hours}:${props.minutes}:open`
    : `${props.hours}:${props.minutes}:inline`;
  return <TimePickerContent key={remountKey} {...props} />;
}

function TimePickerContent({
  hours,
  minutes,
  onChange,
  headline = 'Enter time (24h)',
  onCancel,
  onConfirm,
  modal = false,
  style,
  testID,
}: TimePickerProps): React.ReactElement {
  const { theme } = useTheme();
  const [hourText, setHourText] = useState(pad2(hours));
  const [minuteText, setMinuteText] = useState(pad2(minutes));
  const [focusedField, setFocusedField] = useState<'hour' | 'minute' | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const handleHourChange = (raw: string) => {
    const cleaned = raw.replace(/\D/g, '').slice(0, 2);
    setHourText(cleaned);
    setErrorText(null);
    const parsedH = parseBoundedNumber(cleaned, 23);
    const parsedM = parseBoundedNumber(minuteText, 59);
    if (parsedH !== null && parsedM !== null && !onConfirm) {
      onChange?.(parsedH, parsedM);
    }
  };

  const handleMinuteChange = (raw: string) => {
    const cleaned = raw.replace(/\D/g, '').slice(0, 2);
    setMinuteText(cleaned);
    setErrorText(null);
    const parsedH = parseBoundedNumber(hourText, 23);
    const parsedM = parseBoundedNumber(cleaned, 59);
    if (parsedH !== null && parsedM !== null && !onConfirm) {
      onChange?.(parsedH, parsedM);
    }
  };

  const handleConfirmPress = () => {
    const parsedH = parseBoundedNumber(hourText, 23);
    const parsedM = parseBoundedNumber(minuteText, 59);
    if (parsedH === null) {
      setErrorText('Enter an hour from 00 to 23.');
      return;
    }
    if (parsedM === null) {
      setErrorText('Enter minutes from 00 to 59.');
      return;
    }
    setHourText(pad2(parsedH));
    setMinuteText(pad2(parsedM));
    setErrorText(null);
    onChange?.(parsedH, parsedM);
    onConfirm?.(parsedH, parsedM);
  };

  const renderFieldBox = (
    field: 'hour' | 'minute',
    val: string,
    onChangeVal: (text: string) => void,
    caption: string,
    defaultNum: number,
    maxNum: number,
  ) => {
    const focused = focusedField === field;
    const inputBg = focused
      ? theme.colors.primaryContainer
      : theme.colors.surfaceContainerHighest;
    const inputFg = focused
      ? theme.colors.onPrimaryContainer
      : theme.colors.onSurface;

    return (
      <View style={styles.fieldCol}>
        <TextInput
          testID={testID ? `${testID}-${field}` : `time-picker-${field}`}
          value={val}
          onChangeText={onChangeVal}
          onFocus={() => setFocusedField(field)}
          onBlur={() => {
            setFocusedField(null);
            const parsed = parseBoundedNumber(val, maxNum);
            if (parsed !== null) {
              if (field === 'hour') setHourText(pad2(parsed));
              else setMinuteText(pad2(parsed));
            } else if (!val.trim()) {
              if (field === 'hour') setHourText(pad2(defaultNum));
              else setMinuteText(pad2(defaultNum));
            }
          }}
          keyboardType="number-pad"
          inputMode="numeric"
          maxLength={2}
          selectTextOnFocus
          accessibilityLabel={caption}
          style={[
            styles.boxInput,
            {
              borderRadius: theme.shape.small,
              backgroundColor: inputBg,
              color: inputFg,
              borderWidth: focused ? 2 : 0,
              borderColor: focused ? theme.colors.textPrimaryAccessible : 'transparent',
              fontFamily: theme.typography.displayMedium.fontFamily,
              fontSize: theme.typography.displayMedium.fontSize,
              lineHeight: theme.typography.displayMedium.lineHeight,
              fontVariant: ['tabular-nums'],
            },
          ]}
        />
        <Text
          style={{
            fontFamily: theme.typography.bodySmall.fontFamily,
            fontSize: theme.typography.bodySmall.fontSize,
            lineHeight: theme.typography.bodySmall.lineHeight,
            color: theme.colors.onSurfaceVariant,
          }}
        >
          {caption}
        </Text>
      </View>
    );
  };

  const panel = (
    <View
      testID={testID}
      accessibilityViewIsModal={modal}
      style={[
        styles.panel,
        {
          backgroundColor: theme.colors.surfaceContainerHigh,
          borderRadius: theme.shape.extraLarge,
          padding: theme.spacing.space24,
        },
        style,
      ]}
    >
      <Text
        style={{
          fontFamily: theme.typography.labelMedium.fontFamily,
          fontSize: theme.typography.labelMedium.fontSize,
          lineHeight: theme.typography.labelMedium.lineHeight,
          letterSpacing: theme.typography.labelMedium.letterSpacing,
          color: theme.colors.onSurfaceVariant,
          marginBottom: theme.spacing.space20,
        }}
      >
        {headline}
      </Text>

      <View style={styles.inputsRow}>
        {renderFieldBox('hour', hourText, handleHourChange, 'Hour', hours, 23)}
        <Text
          style={{
            fontFamily: theme.typography.displayMedium.fontFamily,
            fontSize: theme.typography.displayMedium.fontSize,
            lineHeight: theme.typography.displayMedium.lineHeight,
            color: theme.colors.onSurface,
            width: 24,
            textAlign: 'center',
            paddingTop: 8,
          }}
        >
          :
        </Text>
        {renderFieldBox('minute', minuteText, handleMinuteChange, 'Minute', minutes, 59)}
      </View>

      {errorText ? (
        <Text
          testID={testID ? `${testID}-error` : 'time-picker-error'}
          style={{
            fontFamily: theme.typography.bodySmall.fontFamily,
            fontSize: theme.typography.bodySmall.fontSize,
            lineHeight: theme.typography.bodySmall.lineHeight,
            color: theme.colors.textError,
            marginTop: theme.spacing.space12,
          }}
        >
          {errorText}
        </Text>
      ) : null}

      {onCancel || onConfirm ? (
        <View style={styles.actions}>
          {onCancel ? (
            <Button
              testID={testID ? `${testID}-cancel` : 'time-picker-cancel'}
              variant="text"
              onPress={onCancel}
            >
              Cancel
            </Button>
          ) : null}
          {onConfirm ? (
            <Button
              testID={testID ? `${testID}-ok` : 'time-picker-ok'}
              variant="text"
              onPress={handleConfirmPress}
            >
              OK
            </Button>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  if (!modal) {
    return panel;
  }

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={styles.modalRoot}>
        <Pressable
          testID={testID ? `${testID}-backdrop` : 'time-picker-backdrop'}
          accessibilityLabel="Close time picker"
          onPress={onCancel}
          style={[StyleSheet.absoluteFill, styles.scrim, { backgroundColor: theme.colors.scrim }]}
        />
        {panel}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  scrim: {
    opacity: 0.32,
  },
  panel: {
    width: '100%',
    maxWidth: 320,
  },
  inputsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: 8,
  },
  fieldCol: {
    gap: 6,
  },
  boxInput: {
    width: 96,
    height: 72,
    textAlign: 'center',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 20,
  },
});
