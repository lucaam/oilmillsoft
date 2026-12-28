# Whitelist vulture per Django, DRF, django-filter, Channels e Celery: nomi che il framework
# chiama da solo (hook, attributi di configurazione), quindi mai "codice morto" anche se nessun
# modulo li cita. Si passa a vulture come file da analizzare:
#   uvx vulture apps/backend/oilmill <questo file> --min-confidence 60 --exclude '*/migrations/*'
# vulture non esegue il file: conta solo i nomi che compaiono. `_` è un segnaposto.
# I nomi usati solo per stringa (campi nelle tuple dei serializer, lookup `campo__isnull`,
# campi JSON letti dal frontend, handler Channels da "type") li toglie vulture_filtra.py.

# Python
_.__str__
_.__repr__
_.__init__
_.__call__
_.__enter__
_.__exit__
_.__eq__
_.__hash__
_.__iter__
_.__len__
_.__bool__
_.__doc__
_.__all__
_.__slots__
_.__set_name__
_.__get__

# Modelli e Meta
_.Meta
_.abstract
_.app_label
_.base_manager_name
_.constraints
_.db_table
_.default_permissions
_.default_related_name
_.get_latest_by
_.indexes
_.managed
_.ordering
_.permissions
_.proxy
_.unique_together
_.verbose_name
_.verbose_name_plural
_.objects
_.clean
_.clean_fields
_.full_clean
_.save
_.delete
_.natural_key
_.get_absolute_url
_.from_db
_.get_queryset
_.contribute_to_class
_.deconstruct
_.db_type
_.from_db_value
_.to_python
_.get_prep_value

# Admin
_.actions
_.admin_order_field
_.autocomplete_fields
_.boolean
_.date_hierarchy
_.delete_model
_.description
_.empty_value_display
_.extra
_.fields
_.fieldsets
_.formfield_for_foreignkey
_.get_readonly_fields
_.has_add_permission
_.has_change_permission
_.has_delete_permission
_.has_module_permission
_.has_view_permission
_.inlines
_.list_display
_.list_display_links
_.list_filter
_.list_per_page
_.list_select_related
_.model
_.raw_id_fields
_.readonly_fields
_.save_model
_.search_fields
_.short_description
_.site_header
_.site_title
_.index_title

# Management command
_.Command
_.help
_.add_arguments
_.handle
_.requires_migrations_checks
_.requires_system_checks
_.output_transaction

# AppConfig, URL, ASGI, middleware
_.default_auto_field
_.label
_.name
_.ready
_.urlpatterns
_.websocket_urlpatterns
_.app_name
_.application
_.process_exception
_.process_request
_.process_response
_.process_view

# DRF: viste e viewset
_.authentication_classes
_.filter_backends
_.filterset_class
_.filterset_fields
_.http_method_names
_.lookup_field
_.lookup_url_kwarg
_.lookup_value_regex
_.ordering_fields
_.pagination_class
_.parser_classes
_.permission_classes
_.queryset
_.renderer_classes
_.serializer_class
_.throttle_classes
_.throttle_scope
_.versioning_class
_.versioning_scheme
_.dispatch
_.finalize_response
_.get_authenticators
_.get_exception_handler
_.get_object
_.get_permissions
_.get_serializer
_.get_serializer_class
_.get_serializer_context
_.get_throttles
_.handle_exception
_.initial
_.initialize_request
_.perform_create
_.perform_destroy
_.perform_update
_.list
_.retrieve
_.create
_.update
_.partial_update
_.destroy
_.get
_.post
_.put
_.patch
_.head
_.options

# DRF: serializer, campi, validazione
_.depth
_.exclude
_.extra_kwargs
_.read_only_fields
_.get_fields
_.get_extra_kwargs
_.run_validation
_.to_internal_value
_.to_representation
_.validate

# DRF: paginazione, permessi, throttle, eccezioni, autenticazione
_.max_page_size
_.page_query_param
_.page_size
_.page_size_query_param
_.get_paginated_response
_.get_paginated_response_schema
_.paginate_queryset
_.has_object_permission
_.has_permission
_.message
_.code
_.allow_request
_.get_cache_key
_.rate
_.scope
_.THROTTLE_RATES
_.timer
_.wait
_.default_code
_.default_detail
_.status_code
_.authenticate
_.authenticate_header

# Channels
_.connect
_.disconnect
_.receive
_.receive_json
_.websocket_connect
_.websocket_disconnect
_.websocket_receive
_.groups
_.channel_layer_alias

# Admin: hook che Django chiama per nome
_.delete_queryset
_.get_urls
_.login_form
_.get_search_results
_.lookup_allowed

# expat (parser XML): callback assegnate come attributi
_.StartElementHandler
_.EndElementHandler
_.CharacterDataHandler
_.XmlDeclHandler
_.StartDoctypeDeclHandler
_.EndDoctypeDeclHandler
_.EntityDeclHandler
_.UnparsedEntityDeclHandler
_.ExternalEntityRefHandler
_.ProcessingInstructionHandler
_.CommentHandler
_.DefaultHandler
_.DefaultHandlerExpand
_.NotationDeclHandler
_.StartNamespaceDeclHandler

# Attributi che librerie e framework leggono per nome
_.resolve_scope  # channels.auth.AuthMiddleware
_._wrapped  # django.utils.functional.LazyObject
_.format_kwarg  # DRF APIView, impostati a mano su una vista
_.accepted_renderer
_.accepted_media_type
_.hAlign  # reportlab Flowable
_.compress_type  # zipfile.ZipInfo
_.buffer_text  # expat

# Firme imposte dal framework (argomenti obbligatori non usati)
_.close_code
_.sender
_.created
_.raw
_.using
_.update_fields

# Logging, cache, Celery
_.filter
_.format
_.emit
_.on_failure
_.on_success
_.on_retry
_.autoretry_for
_.retry_backoff
_.max_retries
