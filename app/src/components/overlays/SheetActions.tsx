import React, { useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import type { ButtonProps } from '../actions/Button';
import { useTheme } from '../../theme';

interface SheetActionsProps {
  primary: React.ReactElement<ButtonProps>;
  secondary?: React.ReactElement<ButtonProps>;
  testID?: string;
}

/** Keep sheet actions readable without changing the separate swap card layout. */
export function SheetActions({ primary, secondary, testID }: SheetActionsProps): React.ReactElement {
  const { theme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const width = useRef(0);
  const [wrappedAtScale, setWrappedAtScale] = useState<number | null>(null);
  const stacked = fontScale >= 1.3 || wrappedAtScale === fontScale;
  const fullWidth = stacked || !secondary;

  const action = (button: React.ReactElement<ButtonProps>, key: string) =>
    React.cloneElement(button, {
      key,
      size: 'sheet',
      fullWidth,
      style: [button.props.style, !fullWidth && { flex: 1 }],
      onLabelTextLayout: (event) => {
        button.props.onLabelTextLayout?.(event);
        if (secondary && !stacked && event.nativeEvent.lines.length > 1) {
          setWrappedAtScale(fontScale);
        }
      },
    });

  const primaryButton = action(primary, 'primary');
  const secondaryButton = secondary ? action(secondary, 'secondary') : null;

  return (
    <View
      testID={testID}
      onLayout={(event) => {
        const nextWidth = event.nativeEvent.layout.width;
        // Recheck wrapping when the available width changes. A one-line stacked
        // label must not toggle the layout back and forth on its own.
        if (width.current > 0 && nextWidth !== width.current) {
          setWrappedAtScale(null);
        }
        width.current = nextWidth;
      }}
      style={{
        flexDirection: stacked ? 'column' : 'row',
        alignItems: 'stretch',
        gap: theme.spacing.space12,
      }}
    >
      {stacked ? [primaryButton, secondaryButton] : [secondaryButton, primaryButton]}
    </View>
  );
}
