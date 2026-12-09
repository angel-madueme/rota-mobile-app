# 0051: FlashList for the Activity Tab

Status: accepted
Date: 2026-12-09

## Problem

FR-FEED-04 needs a long, paginated Activity list with recycled rows. The PRD and AGENTS.md already name FlashList. Section 15 requires a record for pinned versions.

## Options considered

1. FlatList. Rejected because the agreed feed uses FlashList recycling.
2. FlashList v2 selected by Expo install (chosen).

## Choice

Run npx expo install @shopify/flash-list from app. Expo SDK 58 selects the compatible ~2.3.2 range; the lockfile pins 2.3.3.

The installed README says v2 is JavaScript only and requires React Native's new architecture. No native rebuild is needed for this addition. Use the installed v2 declarations for data, renderItem, keyExtractor, getItemType, onEndReached, onEndReachedThreshold, refreshing, onRefresh, ListEmptyComponent, ListFooterComponent, contentContainerStyle and maintainVisibleContentPosition. Do not use v1 size estimates.

## Consequences

Rows recycle by event type with stable event ids. Pagination stays in TanStack Query. The list adds no persisted offline feed or native dependency.
