ALTER TABLE clips ADD COLUMN type TEXT NOT NULL DEFAULT ''; -- '' is text, else the image's type. The image itself is in KV, under the clip's id.
