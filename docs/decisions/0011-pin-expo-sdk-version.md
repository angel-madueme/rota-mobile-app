# 0011: Pin Expo SDK Version

Status: accepted
Date: 2026-10-19

## Problem
Expo SDK updates introduce breaking changes to APIs, native module bridges, and EAS Build configs.

## Options considered
1. Unpinned floating Expo SDK version.
2. Pinned current stable Expo SDK version.

## Choice
Pin Expo SDK to `58.0.14`.

## Why
`58.0.14` is the verified installed Expo SDK, ensuring compatibility with Expo Router and EAS Build for Android.

## Consequences
All Expo and native packages must match SDK 58 compatibility requirements.
