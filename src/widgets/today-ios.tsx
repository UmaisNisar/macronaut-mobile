import { Gauge, HStack, ProgressView, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { containerBackground, font, foregroundStyle, gaugeStyle, padding, tint, widgetURL } from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";

import type { WidgetSnapshot } from "@/lib/widget-data";

/**
 * The iOS home-screen and lock-screen widget: calories left today, the jar
 * as a bar, and protein. A tap opens the app on the composer.
 *
 * The function below is not run by the app: the 'widget' directive turns it
 * into source that the widget extension runs in a runtime of its own, which
 * is why it repeats its colours and arithmetic instead of importing them —
 * it can see nothing outside itself, only the props it is given (see
 * lib/widget-data.ts, which makes them). Only loaded on an iOS build that
 * has the native module; Expo Go does not.
 */

export type TodayWidgetProps = WidgetSnapshot;

function TodayWidget(props: TodayWidgetProps, environment: WidgetEnvironment) {
  "widget";
  const dark = environment.colorScheme === "dark";
  const ink = dark ? "#F4F0FF" : "#2E2545";
  const soft = dark ? "#B8AEDB" : "#6B6186";
  const violet = dark ? "#9C88FF" : "#6A4EF0";
  const peach = "#FF8A5B";
  const background = dark ? "#1E1830" : "#F7F5FF";
  // Thousands by hand: the widget runtime is not promised Intl. And no
  // regular expression: this function travels as text, and the backslashes
  // a regex needs do not survive the trip.
  const grouped = (n: number) => {
    const digits = String(Math.round(n));
    let out = "";
    for (let i = 0; i < digits.length; i++) {
      if (i > 0 && (digits.length - i) % 3 === 0) out += ",";
      out += digits[i];
    }
    return out;
  };
  const left = props.target - props.eaten;
  const over = left < 0;
  const value = grouped(Math.abs(left));
  const jar = props.target > 0 ? Math.min(1, props.eaten / props.target) : 0;
  const proteinShare = props.proteinTarget > 0 ? Math.min(1, props.protein / props.proteinTarget) : 0;
  const link = widgetURL("macronautmobile://log");

  // No target means no account on the phone: nothing to show but the way in.
  if (props.target <= 0) {
    return (
      <VStack alignment="leading" spacing={4} modifiers={[containerBackground(background, "widget"), link]}>
        <Text modifiers={[font({ size: 13, weight: "semibold", design: "rounded" }), foregroundStyle(soft)]}>🍓 Macronaut</Text>
        <Text modifiers={[font({ size: 15, weight: "bold", design: "rounded" }), foregroundStyle(ink)]}>Open the app to sign in</Text>
      </VStack>
    );
  }
  if (environment.widgetFamily === "accessoryInline") {
    return <Text modifiers={[link]}>{`🍓 ${value} kcal ${over ? "over" : "left"}`}</Text>;
  }
  if (environment.widgetFamily === "accessoryCircular") {
    return (
      <Gauge value={jar} modifiers={[gaugeStyle("circularCapacity"), link]} currentValueLabel={<Text>{Math.abs(left)}</Text>}>
        <Text>kcal</Text>
      </Gauge>
    );
  }
  if (environment.widgetFamily === "accessoryRectangular") {
    return (
      <VStack alignment="leading" modifiers={[link]}>
        <Text modifiers={[font({ size: 15, weight: "bold", design: "rounded" })]}>{`${value} kcal ${over ? "over" : "left"}`}</Text>
        <ProgressView value={jar} />
        <Text modifiers={[font({ size: 12 })]}>{`Protein ${props.protein} / ${props.proteinTarget} g`}</Text>
      </VStack>
    );
  }

  const medium = environment.widgetFamily === "systemMedium";
  return (
    <VStack alignment="leading" spacing={6} modifiers={[containerBackground(background, "widget"), link]}>
      <HStack>
        <Text modifiers={[font({ size: 13, weight: "semibold", design: "rounded" }), foregroundStyle(soft)]}>🍓 Today</Text>
        <Spacer />
        {medium ? (
          <Text modifiers={[font({ size: 13, weight: "semibold", design: "rounded" }), foregroundStyle(violet)]}>Tap to log +</Text>
        ) : null}
      </HStack>
      <Spacer />
      <Text modifiers={[font({ size: medium ? 34 : 30, weight: "bold", design: "rounded" }), foregroundStyle(over ? peach : ink)]}>{value}</Text>
      <Text modifiers={[font({ size: 13, weight: "medium", design: "rounded" }), foregroundStyle(soft)]}>
        {over ? "kcal over" : `kcal left of ${grouped(props.target)}`}
      </Text>
      <ProgressView value={jar} modifiers={[tint(over ? peach : violet)]} />
      {medium ? (
        <VStack alignment="leading" spacing={4} modifiers={[padding({ top: 4 })]}>
          <Text modifiers={[font({ size: 12, weight: "semibold", design: "rounded" }), foregroundStyle(soft)]}>
            {`💪 Protein ${props.protein} / ${props.proteinTarget} g`}
          </Text>
          <ProgressView value={proteinShare} modifiers={[tint("#2BB673")]} />
        </VStack>
      ) : (
        <Text modifiers={[font({ size: 12, weight: "semibold", design: "rounded" }), foregroundStyle(soft)]}>
          {`💪 ${props.protein} / ${props.proteinTarget} g`}
        </Text>
      )}
    </VStack>
  );
}

export const todayWidget = createWidget<TodayWidgetProps>("MacronautToday", TodayWidget);
