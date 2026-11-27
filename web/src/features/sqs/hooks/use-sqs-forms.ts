import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { ApiClientError } from "@/lib/api-client";

import {
  createQueueSchema,
  sendMessageSchema,
  type TCreateQueueBody,
  type TCreateQueueValues,
  type TSendMessageBody,
  type TSendMessageValues,
} from "../schemas/sqs-schemas";
import { useCreateQueue } from "./use-queues";
import { useSendMessage } from "./use-messages";

const fieldOf = (err: unknown) =>
  err instanceof ApiClientError ? (Object.keys((err.details?.fields as Record<string, unknown>) ?? {})[0] ?? null) : null;

export function useCreateQueueForm(onCreated: (name: string) => void) {
  const mutation = useCreateQueue();
  const form = useForm<TCreateQueueValues, unknown, TCreateQueueBody>({
    resolver: zodResolver(createQueueSchema),
    defaultValues: {
      name: "",
      fifo: false,
      visibilityTimeout: 30,
      retentionSeconds: 345600,
      delaySeconds: 0,
      contentBasedDeduplication: false,
      deadLetterQueue: "",
      maxReceiveCount: 3,
    },
  });

  const handleSubmit = form.handleSubmit(async (values) => {
    try {
      await mutation.mutateAsync(values);
      form.reset();
      onCreated(values.name);
    } catch (err) {
      const field = fieldOf(err) === "deadLetterQueue" ? "deadLetterQueue" : "name";
      form.setError(field, { message: err instanceof ApiClientError ? err.message : "The queue could not be created" });
    }
  });

  return { form, handleSubmit, isSubmitting: form.formState.isSubmitting, errors: form.formState.errors };
}

export function useSendMessageForm(queue: string, onSent: (messageId: string) => void) {
  const mutation = useSendMessage(queue);
  const form = useForm<TSendMessageValues, unknown, TSendMessageBody>({
    resolver: zodResolver(sendMessageSchema),
    defaultValues: { body: "", attributes: [], delaySeconds: 0, groupId: "", deduplicationId: "" },
  });
  const attributes = useFieldArray({ control: form.control, name: "attributes" });

  const handleSubmit = form.handleSubmit(async (values) => {
    try {
      const sent = await mutation.mutateAsync(values);
      form.reset({ ...values, body: "", deduplicationId: "" });
      onSent(sent.messageId);
    } catch (err) {
      const field = fieldOf(err) === "groupId" ? "groupId" : "body";
      form.setError(field, { message: err instanceof ApiClientError ? err.message : "The message could not be sent" });
    }
  });

  return { form, attributes, handleSubmit, isSubmitting: form.formState.isSubmitting, errors: form.formState.errors };
}
