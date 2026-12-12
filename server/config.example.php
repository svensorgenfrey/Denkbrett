<?php
// Copy to private/config.php. Keep config.php and runtime data out of version control.
return [
    'public_url' => 'https://sorgenfrey.de/denkbrett/',
    'google_client_id' => '',
    'google_client_secret' => '',
    'google_picker_api_key' => '',
    'google_project_number' => '',
    // Empty = protected server/private/ directory within the webspace; PHP determines its absolute path.
    // Alternatively set an absolute directory outside the document root. Never delete live lock files.
    'private_dir' => '',
];
