# 0012: Pin React Native Version

Status: accepted
Date: 2026-10-19

## Problem
React Native releases must match Expo native bridges, Hermes engine, and Android Gradle toolchains.

## Options considered
1. Floating React Native version.
2. Pinned version specified by Expo SDK 58.

## Choice
Pin React Native to `0.88.0`.

## Why
React Native `0.88.0` is the locked dependency provided by Expo SDK 58.

## Consequences
React Native upgrades are tied directly to Expo SDK version updates.
