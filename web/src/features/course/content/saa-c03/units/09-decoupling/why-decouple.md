When one component calls another directly, they share each other's bad days. If the order service writes straight to the database, a sales spike that the database can't absorb turns into failed orders. If the order service calls billing, inventory and email one after another, any one of them being slow makes checkout slow, and adding a fourth means changing the order service.

**Decoupling** puts something in the middle that accepts work now and hands it over later, or to many receivers:

| Problem | Decoupled answer |
|---|---|
| Producers are faster than consumers, in bursts | A **queue** absorbs the burst; consumers work at their own pace (SQS) |
| One event must reach several independent receivers | **Publish/subscribe**: send once, every subscriber gets a copy (SNS, EventBridge) |
| Receivers care about different events | **Routing by content**: rules decide who gets what (EventBridge, SNS filter policies) |
| Many records per second, read by several applications, replayable | A **stream** (Kinesis Data Streams) |

## What the exam looks for

When a question says *"must not lose"*, *"spikes"*, *"process later"*, *"independently"* or *"without changing the producer"*, it's almost always asking for one of these. The rest of this unit is about telling them apart.
