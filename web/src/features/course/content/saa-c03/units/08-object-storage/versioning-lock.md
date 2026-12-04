**Versioning** keeps every version of every object, so an overwrite or a delete can be undone. **Object Lock** and **MFA Delete** go further: they stop versions from being deleted at all.

## Versioning

A bucket is in one of three states: **unversioned** (the default), **versioning-enabled**, or **versioning-suspended**. Once enabled, it can be suspended but never returns to unversioned.

With versioning enabled:

- Every `PUT` creates a new **version** with its own version ID. The newest is the **current version**; the others are **noncurrent**.
- A `DELETE` without a version ID removes nothing. It adds a **delete marker**, which becomes the current version, so the object seems gone: a `GET` returns 404 and listings skip it.
- To **undo** that delete, remove the delete marker. To get an old version back, copy it on top, or `GET` it by version ID.
- A `DELETE` **with a version ID** removes that version for good.
- Objects stored before versioning was enabled have the version ID `null`.
- **Every version is billed** as a full object. Lifecycle rules for noncurrent versions keep the cost in check (lesson 3).

**Trap:** "Protect against accidental deletes and overwrites" is versioning. It doesn't stop someone with `s3:DeleteObjectVersion` from deleting versions on purpose: that takes MFA Delete or Object Lock.

## MFA Delete

With **MFA Delete** on, two actions need a valid MFA code in the request: **permanently deleting a version** and **changing the bucket's versioning state**.

- Only the **root user** of the bucket owner's account can turn it on, and only with the CLI or API, not the console.
- MFA Delete can't be combined with a lifecycle configuration on the same bucket.

## Object Lock

**Object Lock** stores versions as **write once, read many (WORM)**: a locked version can't be deleted or overwritten until its retention ends. It needs versioning, and it can be turned on when you create a bucket or later. Once on, it can't be turned off, and versioning can't be suspended.

| Protection | Who can remove it early | Use it for |
|---|---|---|
| **Governance mode** retention | Users with `s3:BypassGovernanceRetention` who send the bypass header | Protection from most users, with an escape hatch; testing retention settings |
| **Compliance mode** retention | **Nobody**, not even the root user. The only way out is to close the account | Regulations that require WORM storage (for example SEC 17a-4) |
| **Legal hold** | Anyone with `s3:PutObjectLegalHold` | Litigation: no end date, independent of retention |

- Retention can be a fixed **retain-until date**, or (new in 2026) a **variable retention** with an event hold that starts the countdown only when you release it.
- A **default retention** on the bucket applies a mode and period to every new version.
- Retention can be lengthened later, but a compliance-mode period can't be shortened.

**Trap:** "No one, including administrators, may delete these records for 7 years" is Object Lock in **compliance** mode. Governance mode can be bypassed, so it doesn't meet that wording.

**Trap:** Vault Lock belongs to the legacy Amazon Glacier vault service, which is closed to new customers (lesson 2). For new designs, WORM retention in S3 is Object Lock, which also protects objects in the Glacier storage classes.

```tryit
{
  "title": "Versions and a delete marker",
  "href": "/s3",
  "steps": [
    "Press **Create bucket**, enter `course-versioned` as **Bucket name**, and create it.",
    {
      "text": "This console has no versioning switch. In a shell set up as in unit 0, turn versioning on:",
      "code": "aws s3api put-bucket-versioning --bucket course-versioned --versioning-configuration Status=Enabled"
    },
    "Open the bucket, press **Upload**, then **Choose files**, pick a small text file named `notes.txt`, press **Upload 1 file**, then **Close**.",
    "Click `notes.txt` in the list. Under the object's properties, **Version** shows a version ID.",
    "Change the file on your computer and upload it again under the same name. Click it: **Version** shows a different ID.",
    "Tick the checkbox next to `notes.txt` and press **Delete**. The dialog warns that a versioned bucket gets delete markers instead. Press **Delete**: the object leaves the list.",
    {
      "text": "List what the bucket really holds: two versions and a delete marker, which is the latest.",
      "code": "aws s3api list-object-versions --bucket course-versioned --prefix notes.txt"
    },
    {
      "text": "Delete the marker by its version ID (copy it from `DeleteMarkers` in the output), then press the **Refresh** icon in the console: `notes.txt` is back, at its second version.",
      "code": "aws s3api delete-object --bucket course-versioned --key notes.txt --version-id MARKER_VERSION_ID"
    },
    "To clean up, press **Delete bucket**, tick **empty and delete it now**, enter the bucket name, and press **Delete bucket**. Emptying removes every version and delete marker."
  ],
  "note": "Measured in the emulator (2026-12-04): each upload gets a version ID, a delete adds a delete marker as the latest version, and deleting the marker brings the object back at its last version. Object Lock and MFA Delete aren't tested in the emulator: their behaviour is as described on AWS."
}
```
