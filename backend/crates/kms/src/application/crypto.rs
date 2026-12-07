use aws_smithy_types::base64;

use super::KmsUseCases;
use crate::{
    domain::{Context, DataKey, Decrypted, Encrypted, rules},
    error::KmsError,
};

impl KmsUseCases {
    #[tracing::instrument(skip(self, plaintext, context))]
    pub async fn encrypt(
        &self,
        key: &str,
        plaintext: &str,
        context: &Context,
    ) -> Result<Encrypted, KmsError> {
        let sent = self.store.encrypt(key, plaintext.as_bytes(), context).await;
        let (blob, key_arn) = sent.map_err(KmsError::worded)?;
        Ok(Encrypted {
            ciphertext: base64::encode(blob),
            key_arn,
        })
    }

    /// A symmetric ciphertext names its key: none is asked for.
    #[tracing::instrument(skip(self, ciphertext, context))]
    pub async fn decrypt(
        &self,
        ciphertext: &str,
        context: &Context,
    ) -> Result<Decrypted, KmsError> {
        let blob = rules::decode_base64(ciphertext);
        let sent = self.store.decrypt(&blob, context).await;
        let (plain, key_arn) = sent.map_err(KmsError::worded)?;
        Ok(Decrypted {
            text: rules::text_of(&plain),
            base64: base64::encode(&plain),
            key_arn,
        })
    }

    #[tracing::instrument(skip(self, context))]
    pub async fn data_key(
        &self,
        key: &str,
        spec: &str,
        context: &Context,
    ) -> Result<DataKey, KmsError> {
        let made = self.store.data_key(key, spec, context).await;
        let (plain, blob, key_arn) = made.map_err(KmsError::worded)?;
        Ok(DataKey {
            plaintext: base64::encode(&plain),
            ciphertext: base64::encode(blob),
            key_arn,
            bytes: plain.len(),
        })
    }
}
