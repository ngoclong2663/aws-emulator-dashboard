/// Every item of a paginated call.
macro_rules! all {
    ($request:expr) => {
        $request
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?
    };
}

mod aws_cost;
mod aws_design;
mod aws_diagram;
mod aws_tags;
mod price_list;
mod saved_prices;

pub use aws_tags::AwsTagStore;
pub use price_list::AwsPriceList;
pub use saved_prices::FileSavedPrices;
