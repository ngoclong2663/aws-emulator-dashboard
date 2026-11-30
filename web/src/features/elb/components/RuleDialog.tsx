"use client";

import { useState } from "react";
import { toast } from "sonner";

import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiClientError } from "@/lib/api-client";
import { errorField, errorMessage } from "@/lib/form-errors";

import { createRuleApi, updateRuleApi } from "../api/elb-api";
import { useElbMutation, useTargetGroups } from "../hooks/use-elb";
import { EMPTY_ACTION, formProblem, toBody, toForm } from "../lib/action-form";
import { conditionErrors, newCondition, toCondition, toConditionForm, type TRuleErrors } from "../lib/rule-form";
import { actionSchema } from "../schemas/elb-schemas";
import { createRuleSchema, type TCreateRuleBody } from "../schemas/rule-schemas";
import type { TListener, TLoadBalancerDetails, TRule } from "../types";
import { ActionFields } from "./ActionFields";
import { ConditionFields } from "./ConditionFields";

type RuleDialogProps = {
  lb: TLoadBalancerDetails;
  listener: TListener;
  /** Undefined: add one. */
  rule?: TRule;
  onClose: () => void;
};

const NO_ERRORS: TRuleErrors = { rows: {} };

/** Mounted only while open. */
export function RuleDialog({ lb, listener, rule, onClose }: RuleDialogProps) {
  const groups = useTargetGroups({ vpc: lb.vpcId });
  const [conditions, setConditions] = useState(() => (rule ? rule.conditions.map(toConditionForm) : [newCondition("path-pattern")]));
  const [action, setAction] = useState(() => (rule ? toForm(rule.actions[0]) : EMPTY_ACTION));
  const [priority, setPriority] = useState("");
  const [errors, setErrors] = useState<TRuleErrors>(NO_ERRORS);
  const save = useElbMutation(({ listenerArn, priority: at, ...body }: TCreateRuleBody): Promise<unknown> =>
    rule ? updateRuleApi(rule.arn, body) : createRuleApi({ listenerArn, priority: at, ...body }),
  );

  const submit = async () => {
    const at = priority.trim() === "" ? null : Number(priority);
    const found: TRuleErrors = {
      ...conditionErrors(conditions),
      action: formProblem(action, listener.port) ?? undefined,
      priority: createRuleSchema.shape.priority.safeParse(at).error?.issues[0]?.message,
    };
    setErrors(found);
    if (Object.keys(found.rows).length || found.conditions || found.action || found.priority) return;
    try {
      await save.mutateAsync({ listenerArn: listener.arn, priority: at, conditions: conditions.map(toCondition), action: actionSchema.parse(toBody(action)) });
      toast.success(rule ? "Saved the rule" : "Added the rule");
      onClose();
    } catch (err) {
      const message = errorMessage(err, "The rule could not be saved");
      const onPriority = err instanceof ApiClientError && err.code === "PRIORITY_IN_USE";
      const field = onPriority ? "priority" : errorField(err) === "conditions" ? "conditions" : "action";
      setErrors({ rows: {}, [field]: message });
    }
  };

  return (
    <FormDialog
      title={rule ? `Edit rule ${rule.priority}` : "Add rule"}
      description={`On listener ${listener.protocol}:${listener.port}. Rules are tried in order, and the first that matches decides.`}
      submitLabel={rule ? "Save" : "Add rule"}
      pending={save.isPending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field>
        <FieldLabel>If</FieldLabel>
        <ConditionFields
          value={conditions}
          onChange={(next) => {
            setConditions(next);
            setErrors((e) => ({ ...e, rows: {}, conditions: undefined }));
          }}
          errors={errors.rows}
          error={errors.conditions}
        />
      </Field>
      <Field>
        <FieldLabel>Then</FieldLabel>
        <ActionFields
          value={action}
          onChange={(next) => {
            setAction(next);
            setErrors((e) => ({ ...e, action: undefined }));
          }}
          groups={groups.data?.targetGroups ?? []}
          type={lb.type}
          loadBalancerArn={lb.arn}
          error={errors.action}
        />
      </Field>
      {rule ? null : (
        <Field data-invalid={Boolean(errors.priority)}>
          <FieldLabel htmlFor="rule-priority">
            Priority <span className="font-normal text-counter">- optional</span>
          </FieldLabel>
          <Input
            id="rule-priority"
            type="number"
            min={1}
            max={50000}
            className="max-w-40"
            value={priority}
            onChange={(e) => {
              setPriority(e.target.value);
              setErrors((x) => ({ ...x, priority: undefined }));
            }}
          />
          <FieldDescription>Lower is tried first. Empty: after the other rules.</FieldDescription>
          {errors.priority ? <FieldError>{errors.priority}</FieldError> : null}
        </Field>
      )}
    </FormDialog>
  );
}
