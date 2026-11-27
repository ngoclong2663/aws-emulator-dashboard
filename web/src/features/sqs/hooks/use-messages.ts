import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { deleteMessagesApi, receiveMessagesApi, sendMessageApi } from "../api/sqs-api";
import { sqsKeys } from "../query-keys";
import type { TSendMessageBody } from "../schemas/sqs-schemas";
import type { TMessage } from "../types";

function useInvalidateQueue(queue: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: sqsKeys.queue(queue) }),
      queryClient.invalidateQueries({ queryKey: sqsKeys.queues() }),
    ]);
}

export function useSendMessage(queue: string) {
  const invalidate = useInvalidateQueue(queue);
  return useMutation({ mutationFn: (body: TSendMessageBody) => sendMessageApi(queue, body), onSuccess: invalidate });
}

export type TPollOptions = {
  /** "queue" uses the queue's own visibility timeout; a number overrides it (0 = return at once). */
  visibility: "queue" | number;
  waitSeconds: number;
  max: number;
};

/**
 * "Poll for messages": receiving is not read-only. Each poll hides the messages for the
 * visibility timeout and counts a receive, which can move them to a dead-letter queue.
 */
export function useMessagePoller(queue: string) {
  const invalidate = useInvalidateQueue(queue);
  const [options, setOptions] = useState<TPollOptions>({ visibility: "queue", waitSeconds: 0, max: 10 });
  const [messages, setMessages] = useState<TMessage[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [polledAt, setPolledAt] = useState<string | null>(null);

  const poll = useMutation({
    mutationFn: () =>
      receiveMessagesApi(queue, {
        max: options.max,
        waitSeconds: options.waitSeconds,
        visibilityTimeout: options.visibility === "queue" ? undefined : options.visibility,
      }),
    onSuccess: (data) => {
      setMessages(data.messages);
      setSelected([]);
      setPolledAt(new Date().toISOString());
      return invalidate();
    },
  });

  const remove = useMutation({
    mutationFn: (handles: string[]) => deleteMessagesApi(queue, handles),
    onSuccess: (_data, handles) => {
      setMessages((current) => current.filter((m) => !handles.includes(m.receiptHandle)));
      setSelected([]);
      return invalidate();
    },
  });

  const toggle = (handle: string) =>
    setSelected((current) => (current.includes(handle) ? current.filter((h) => h !== handle) : [...current, handle]));
  const allSelected = messages.length > 0 && selected.length === messages.length;
  const toggleAll = () => setSelected(allSelected ? [] : messages.map((m) => m.receiptHandle));
  const clear = () => {
    setMessages([]);
    setSelected([]);
    setPolledAt(null);
  };

  return { options, setOptions, messages, polledAt, poll, remove, selected, toggle, toggleAll, allSelected, clear };
}
