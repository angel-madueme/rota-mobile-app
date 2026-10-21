import { config } from '../config/env.js';
import {
  maskPushToken,
  parsePushTicketResponse,
  parsePushReceiptResponse,
  parsePushSendArgs,
} from '../lib/expo-push/push-parser.js';

async function sendExpoPushNotification() {
  const args = parsePushSendArgs(process.argv.slice(2));

  if (!args.token) {
    console.error('Error: Expo push token is required.');
    console.log('\nUsage:');
    console.log('  npm --prefix server run spike:s2:send -- <ExpoPushToken> [--dry-run]');
    console.log('  npm --prefix server run spike:s2:send -- --token <ExpoPushToken> [--wait 30] [--dry-run]');
    process.exit(1);
  }

  if (args.dryRun) {
    console.log('====================================================');
    console.log('SPIKE S2: Send Push Notification (DRY RUN)');
    console.log('====================================================\n');
    console.log(`Target Token (masked): ${maskPushToken(args.token)}`);
    console.log(`Wait Seconds:          ${args.waitSeconds}`);
    console.log(`Notification Title:    "${args.title}"`);
    console.log(`Notification Body:     "${args.body}"`);
    console.log(`Channel ID:            SHIFT_CHANGES`);
    console.log(`Data Payload:          ${JSON.stringify({ route: args.route })}`);
    console.log('\n[Dry Run] Parsed token and arguments successfully. Exiting before any network call.');
    return;
  }

  console.log('====================================================');
  console.log('SPIKE S2: Send Push Notification via Expo Push Service');
  console.log('====================================================\n');

  console.log(`Target Token:     ${maskPushToken(args.token)}`);
  console.log(`Notification Title: "${args.title}"`);
  console.log(`Notification Body:  "${args.body}"`);
  console.log(`Channel ID:         SHIFT_CHANGES`);
  console.log(`Data Payload:       ${JSON.stringify({ route: args.route })}`);

  const headers: Record<string, string> = {
    accept: 'application/json',
    'accept-encoding': 'gzip, deflate',
    'content-type': 'application/json',
  };

  const accessToken = config.EXPO_ACCESS_TOKEN || process.env.EXPO_ACCESS_TOKEN;
  if (accessToken) {
    console.log('Using EXPO_ACCESS_TOKEN for authentication (Authorization header attached).');
    headers.Authorization = `Bearer ${accessToken}`;
  } else {
    console.log('No EXPO_ACCESS_TOKEN provided; using default unauthenticated Expo Push API.');
  }

  const payload = {
    to: args.token,
    title: args.title,
    body: args.body,
    channelId: 'SHIFT_CHANGES',
    priority: 'high',
    sound: 'default',
    data: {
      route: args.route,
    },
  };

  console.log('\n--- Step 1: Submitting Push Notification to Expo Push API ---');
  let sendRes: Response;
  try {
    sendRes = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  } catch (err: unknown) {
    console.error(`Network error calling Expo push API: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  console.log(`HTTP Status: ${sendRes.status} ${sendRes.statusText}`);
  let responseData: unknown;
  try {
    responseData = await sendRes.json();
  } catch {
    console.error('Failed to parse Expo push API response as JSON.');
    process.exit(1);
  }

  const ticketResult = parsePushTicketResponse(responseData);

  if (!ticketResult.ok || !ticketResult.ticketId) {
    console.error('\n❌ Push Submission Failed:');
    console.error(`  Error message: ${ticketResult.error}`);
    if (ticketResult.errorCode) {
      console.error(`  Error code:    ${ticketResult.errorCode}`);
    }
    process.exit(1);
  }

  console.log('\n✔ Push Ticket Received:');
  console.log(`  Ticket ID: ${ticketResult.ticketId}`);
  console.log(`  Status:    ok (Accepted by Expo Push Service)`);

  if (args.waitSeconds <= 0) {
    console.log('\n(Receipt inspection skipped because waitSeconds is 0)');
    return;
  }

  console.log(`\n--- Step 2: Waiting ${args.waitSeconds}s for Receipt Delivery to FCM ---`);
  await new Promise((resolve) => setTimeout(resolve, args.waitSeconds * 1000));

  console.log(`Fetching receipt for Ticket ID: ${ticketResult.ticketId}...`);
  let receiptRes: Response;
  try {
    receiptRes = await fetch('https://exp.host/--/api/v2/push/getReceipts', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ids: [ticketResult.ticketId] }),
    });
  } catch (err: unknown) {
    console.error(`Network error calling Expo receipts API: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }

  console.log(`Receipt API HTTP Status: ${receiptRes.status} ${receiptRes.statusText}`);
  let receiptData: unknown;
  try {
    receiptData = await receiptRes.json();
  } catch {
    console.error('Failed to parse Expo receipts response as JSON.');
    return;
  }

  const receiptResult = parsePushReceiptResponse(receiptData, ticketResult.ticketId);

  console.log('\nReceipt Verification Result:');
  if (!receiptResult.found) {
    console.log(`  Status: PENDING / NOT YET AVAILABLE`);
    console.log(`  Note:   Expo has not yet generated a receipt. Expo recommends checking receipts up to 15 minutes after dispatch.`);
  } else if (receiptResult.status === 'ok') {
    console.log(`  Status: OK (Successfully delivered to FCM)`);
    console.log('\n✔ END-TO-END TICKET AND RECEIPT VERIFIED');
  } else {
    console.log(`  Status: ERROR`);
    console.log(`  Message:    ${receiptResult.error}`);
    if (receiptResult.errorCode) {
      console.log(`  Error Code: ${receiptResult.errorCode}`);
    }
  }
}

sendExpoPushNotification().catch((err: unknown) => {
  console.error(`Unexpected script failure: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
