import { useState, useEffect } from 'react';

/**
 * Returns true if an asynchronous request has been pending longer than 5 seconds.
 * Used to display the Render cold-start wake notice: "Waking the server up, this can take up to a minute".
 */
export function useServerWakeNotice(isPending: boolean, delayMs = 5000): boolean {
  const [wakingServer, setWakingServer] = useState(false);

  useEffect(() => {
    if (!isPending) {
      return;
    }

    const timer = setTimeout(() => {
      setWakingServer(true);
    }, delayMs);

    return () => {
      clearTimeout(timer);
      setWakingServer(false);
    };
  }, [isPending, delayMs]);

  return isPending && wakingServer;
}
