from rest_framework.pagination import PageNumberPagination


class StandardPagination(PageNumberPagination):
    """Default API pagination: ``?page=N&page_size=M`` (25 by default, at most 200).

    DRF has no ``PAGE_SIZE_QUERY_PARAM``/``MAX_PAGE_SIZE`` settings: the query parameter
    and the cap must be declared on the pagination class, otherwise ``?page_size=`` is
    silently ignored and every list stops at 25 rows.
    """

    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 200
