from typing import Annotated

from pydantic import Field
from ninja import Router
from ninja.throttling import SimpleRateThrottle

from catalog.public_catalog import get_public_resource, search_resources

router = Router()


class SearchThrottle(SimpleRateThrottle):
    def get_cache_key(self, request):
        return "public-search:" + request.META.get("REMOTE_ADDR", "unknown")


@router.get("/resources")
def list_books(request, page: int = 1, page_size: int = 20):
    return search_resources(request.user, "", page, page_size)


@router.get("/resources/{resource_id}")
def book_details(request, resource_id: Annotated[int, Field(gt=0, le=2**63 - 1)]):
    return {"data": get_public_resource(request.user, resource_id)}


@router.get("/search", throttle=SearchThrottle("60/m"))
def search(request, q: str = "", page: int = 1, page_size: int = 20):
    return search_resources(request.user, q, page, page_size)
